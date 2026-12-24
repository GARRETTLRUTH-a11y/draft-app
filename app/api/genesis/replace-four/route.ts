import { adminDB, append, latest, vault } from "@/lib/genesisStore";
import { memberAccess } from "@/lib/memberAccess";
import { weeklyRelease, genesisRoom } from "@/lib/genesisRelease";
import { loadDirectory } from "@/lib/roleSync";
import { lookup, roleSchool, validId, type Role } from "@/lib/teamRoles";
import { dependencies, replacements } from "@/lib/roleAudit";
import {
  newMapping,
  readyReplacement,
  oldRoleSafe,
  type Pair,
} from "@/lib/roleReplacement";
import { readWagerRoom } from "@/lib/wagerStore";
import { saveSeason } from "@/lib/saveSeason";
import { inspectStyle, type Receipt } from "@/lib/roleStyle";
import { roleIcon, iconSupport, schoolRole } from "@/lib/schoolRoles";

export const maxDuration = 60;
type Operation = {
  pairs: Pair[];
  until: number;
  complete?: boolean;
  originalMap: Record<string, string>;
};
type Style = { until: number; receipts: Record<string, Receipt> };
const reply = (message: string, ok = false) =>
  Response.json({ message, ok }, { headers: { "Cache-Control": "no-store" } });
const labels = ["Colorado State", "Fresno State", "USF", "Boise State"];
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("guard");
}

export async function POST(req: Request) {
  let step = "Commissioner check";
  try {
    if (
      req.headers.get("content-type")?.split(";")[0] !== "application/json" ||
      !weeklyRelease() ||
      (await req.json())?.action !== "replace-four-inactive-schools"
    )
      return reply("Unavailable");
    const owner = await memberAccess(req);
    if (!owner?.owner || owner.id !== genesisRoom)
      return reply("Commissioner required");
    const db = adminDB();
    check((await db.storage.getBucket(vault)).data?.public === false);
    step = "Read school roles";
    let d = await loadDirectory();
    const guild = d.guild;
    const path = "replace-four/" + genesisRoom + "/" + guild;
    const styles = "team-style/" + genesisRoom + "/" + guild;
    const { value, version } = await latest<Operation>(db, path);
    if (value?.complete)
      return reply("Four school roles already replaced.", true);
    if (value && value.until > Date.now())
      return reply("A replacement is still reserved. Check again in a minute.");
    const before = await readWagerRoom(db);
    const history = (await latest<Style>(db, styles)).value;
    check(
      before &&
        history &&
        history.until < Date.now() &&
        d.manage &&
        (await iconSupport(guild)),
    );
    const room = before.season_data;
    const state: Operation = value ?? {
      pairs: replacements.map((school, i) => {
        const found = d.roles.filter((r) => roleSchool(r.name) === school);
        const old = found[0];
        check(
          found.length === 1 &&
            old.name === labels[i] &&
            inspectStyle(old, d, true, history.receipts[old.id])?.displayOk &&
            history.receipts[old.id]?.icon === old.icon,
        );
        check(
          lookup(room, school, d).issue === (i === 3 ? "mapping" : "protected"),
        );
        return { school, old };
      }),
      originalMap: room.discordTeamRoleIds ?? {},
      until: 0,
    };
    let v = version;
    async function record() {
      check(await append(db, path, v, state));
      v++;
    }
    step = "Check membership and channel overrides";
    check(
      state.pairs.length === 4 &&
        state.pairs.every(
          (p, i) => p.school === replacements[i] && p.old.name === labels[i],
        ),
    );
    const uses = await dependencies(d);
    for (const p of state.pairs) {
      check(
        d.roles
          .filter((r) => roleSchool(r.name) === p.school)
          .every((r) => r.id === p.old.id || r.id === p.created?.id),
      );
      if (d.roles.some((r) => r.id === p.old.id))
        check(oldRoleSafe(p, d, uses(p.old.id), room));
      else check(readyReplacement(p, d));
      if (p.created) check(readyReplacement(p, d));
    }
    state.until = Date.now() + 70000;
    await record();
    const url = "https://discord.com/api/v10/guilds/" + guild + "/roles";
    const headers = {
      Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
      "X-Audit-Log-Reason":
        "Genesis%20commissioner%20inactive%20school%20role%20replacement",
    };
    let waitUntil = 0;
    async function write(
      method: "POST" | "DELETE",
      suffix: string,
      body?: object,
    ) {
      if (waitUntil > Date.now())
        await new Promise((r) => setTimeout(r, waitUntil - Date.now()));
      const res = await fetch(url + suffix, {
        method,
        headers: {
          ...headers,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(5000),
        redirect: "error",
        cache: "no-store",
      });
      if (res.headers.get("x-ratelimit-remaining") === "0")
        waitUntil =
          Date.now() +
          Math.ceil(
            1000 * Number(res.headers.get("x-ratelimit-reset-after") ?? "3"),
          ) +
          300;
      if (!res.ok) {
        step += " · Discord " + res.status;
        throw Error();
      }
      return res;
    }
    step = "Validate four transparent logos";
    const logos = await Promise.all(state.pairs.map((p) => roleIcon(p.school)));
    check(logos.every(Boolean));
    for (const [i, p] of state.pairs.entries()) {
      if (p.created) continue;
      step = "Create " + p.old.name;
      const res = await write("POST", "", {
        ...schoolRole(p.school),
        name: p.old.name,
        icon: logos[i],
      });
      const role: Role = await res.json();
      check(
        validId(role.id) &&
          !d.roles.some((r) => r.id === role.id) &&
          role.name === p.old.name &&
          !!role.icon &&
          role.permissions === "0",
      );
      p.created = role;
      await record();
    }
    step = "Verify replacement colors, icons and permissions";
    d = await loadDirectory();
    check(
      d.guild === guild && state.pairs.every((p) => readyReplacement(p, d)),
    );
    const style = await latest<Style>(db, styles);
    check(style.value && style.value.until < Date.now());
    for (const p of state.pairs)
      style.value.receipts[p.created!.id] = {
        school: p.school,
        icon: p.created!.icon!,
      };
    check(await append(db, styles, style.version, style.value));
    step = "Update league mappings";
    const fresh = await readWagerRoom(db);
    check(fresh && fresh.updated_at);
    for (const p of state.pairs) {
      const current = fresh.season_data.discordTeamRoleIds?.[p.school];
      check(
        current === state.originalMap[p.school] || current === p.created!.id,
      );
    }
    const next = newMapping(fresh.season_data, state.pairs, d);
    if (
      !state.pairs.every(
        (p) =>
          fresh.season_data.discordTeamRoleIds?.[p.school] === p.created!.id,
      )
    )
      check(
        !(await saveSeason(db, genesisRoom, next, undefined, fresh.updated_at))
          .error,
      );
    step = "Verify committed website mappings";
    const confirm = await readWagerRoom(db);
    check(
      confirm &&
        state.pairs.every(
          (p) =>
            confirm.season_data.discordTeamRoleIds?.[p.school] ===
            p.created!.id,
        ),
    );
    d = await loadDirectory();
    const last = await dependencies(d);
    check(d.guild === guild);
    for (const p of state.pairs) {
      step = "Retire " + p.old.name;
      check(
        readyReplacement(p, d) &&
          !lookup(confirm.season_data, p.school, d).issue,
      );
      if (!d.roles.some((r) => r.id === p.old.id)) continue;
      check(oldRoleSafe(p, d, last(p.old.id), confirm.season_data));
      check((await write("DELETE", "/" + p.old.id)).status === 204);
    }
    step = "Confirm removal and automatic assignment";
    d = await loadDirectory();
    const final = await readWagerRoom(db);
    check(final && d.guild === guild);
    for (const p of state.pairs) {
      const match = lookup(final.season_data, p.school, d);
      check(
        !match.issue &&
          match.role?.id === p.created!.id &&
          readyReplacement(p, d) &&
          !d.roles.some((r) => r.id === p.old.id) &&
          d.roles.filter((r) => roleSchool(r.name) === p.school).length === 1,
      );
    }
    state.complete = true;
    state.until = 0;
    await record();
    return reply(
      "Four originals removed. Four replacement roles verified with zero permissions, school colors, transparent logos and new mappings.",
      true,
    );
  } catch {
    return reply("Stopped during " + step + ". Review roles before resuming.");
  }
}
