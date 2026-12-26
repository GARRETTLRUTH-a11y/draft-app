import { memberAccess } from "@/lib/memberAccess";
import { adminDB, append, latest, vault } from "@/lib/genesisStore";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import { loadDirectory } from "@/lib/roleSync";
import { lookup, type Role, roleSchool } from "@/lib/teamRoles";
import {
  authorizedStyle,
  cleanupCounts,
  botGaps,
  inspectStyle,
  patchStyle,
  techTeams,
  type Receipt,
} from "@/lib/roleStyle";
import { roleIcon, iconSupport } from "@/lib/schoolRoles";
import type { SeasonData } from "@/lib/season";

export const maxDuration = 60;
type State = {
  until: number;
  receipts: Record<string, Receipt>;
  before?: Role[];
};
const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function POST(req: Request) {
  try {
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
      return reply({}, 415);
    const owner = await memberAccess(req);
    if (
      !owner?.owner ||
      owner.id !== genesisRoom ||
      !("season_data" in owner.data) ||
      !owner.data.season_data ||
      !weeklyRelease()
    )
      return reply({ error: "Commissioner access required." }, 403);
    const room = owner.data.season_data as SeasonData;
    const body = await req.json();
    if (
      !["review", "apply"].includes(body?.action) ||
      typeof body.all !== "boolean" ||
      !Array.isArray(body.skip)
    )
      return reply({}, 400);
    const db = adminDB(),
      d = await loadDirectory();
    const folder = "team-style/" + genesisRoom + "/" + d.guild;
    if ((await db.storage.getBucket(vault)).data?.public !== false)
      throw Error();
    const { value, version } = await latest<State>(db, folder);
    const state = value ?? { until: 0, receipts: {} };
    const rows = d.roles
      .flatMap((r) => {
        const row = inspectStyle(
          r,
          d,
          body.all,
          state.receipts[r.id],
          body.staff === true,
        );
        return row ? [row] : [];
      })
      .sort(
        (a, b) =>
          Number(techTeams.includes(b.school)) -
            Number(techTeams.includes(a.school)) ||
          a.school.localeCompare(b.school),
      );
    const colors = rows.filter(
      (r) =>
        !r.blocked.length &&
        r.iconOk &&
        !r.displayOk &&
        r.role.hoist === r.patch.hoist &&
        r.role.mentionable === r.patch.mentionable &&
        lookup(room, r.school, d).role?.id === r.role.id,
    );
    if (body.colorSchool !== undefined && typeof body.colorSchool !== "string")
      return reply({}, 400);
    const ready = rows
      .map(authorizedStyle)
      .filter(
        (r) =>
          (body.colorSchool === undefined ||
            (r.school === body.colorSchool &&
              colors.some((c) => c.role.id === r.role.id))) &&
          !r.blocked.length &&
          !r.done &&
          (!r.iconOk || !r.displayOk || r.patch.permissions !== undefined) &&
          !body.skip.includes(r.role.id),
      );
    const checks = [...new Set(rows.map((r) => r.school))].map((school) => ({
      school,
      ...lookup(room, school, d),
    }));
    const artwork = ready.filter((r) => !r.iconOk || !r.displayOk);
    const report = {
      colorChanges: colors.map((r) => ({
        school: r.school,
        hex:
          "#" +
          r.patch.colors.primary_color
            .toString(16)
            .padStart(6, "0")
            .toUpperCase(),
      })),
      colorVerified:
        !!body.colorSchool &&
        rows.some(
          (r) =>
            r.school === body.colorSchool &&
            r.displayOk &&
            lookup(room, r.school, d).role?.id === r.role.id,
        ),
      counts: cleanupCounts(rows),
      gaps: botGaps(d),
      staff: rows
        .filter((r) => r.staffFlags.length && !r.blocked.length)
        .map((r) => r.school + " (" + r.staffFlags.join(", ") + ")"),
      total: rows.length,
      schools: checks.length,
      verified: rows.filter((r) => r.done).length,
      remaining: ready.length,
      branded: rows.filter((r) => r.iconOk && r.displayOk).length,
      extras: rows.filter((r) => r.extras).length,
      active: room.players.filter(
        (p) => p.team && !lookup(room, p.team, d).issue,
      ).length,
      assigned: room.players.filter((p) => p.team).length,
      tech: checks
        .filter((c) => techTeams.includes(c.school))
        .map((c) => c.school + " · " + (c.detail || c.issue || "Reassignable")),
      issues: checks
        .filter((c) => c.issue)
        .map((c) => c.school + " (" + (c.detail || c.issue) + ")"),
      blocked: rows
        .filter((r) => r.blocked.length)
        .map((r) => r.school + " (" + r.blocked.join(", ") + ")"),
      other: d.roles
        .filter((r) => !r.managed && !roleSchool(r.name))
        .map((r) => r.name),
    };
    if (body.action === "review" || !ready.length) return reply(report);
    if (state.until > Date.now())
      return reply({ ...report, wait: state.until - Date.now() });
    const batch = (artwork.length ? artwork : ready).slice(0, 10);
    if (artwork.length && !(await iconSupport(d.guild)))
      return reply({ error: "Discord role icons are unavailable." }, 409);
    // Reserve one batch and retain its original Discord fields before any write.
    if (
      !(await append(db, folder, version, {
        ...state,
        until: Date.now() + 65000,
        before: batch.map((r) => r.role),
      }))
    )
      return reply(
        { error: "Another update is running. Review roles again." },
        409,
      );
    const icons = await Promise.all(
      batch.map((r) => (r.iconOk ? undefined : roleIcon(r.school))),
    );
    const failed: { id: string; message: string }[] = [];
    let wait = 0;
    const end = Date.now() + 30000;
    for (const [i, row] of batch.entries()) {
      if (Date.now() > end) break;
      const fail = (why: string) =>
        failed.push({ id: row.role.id, message: row.role.name + " · " + why });
      if (!icons[i] && !row.iconOk) {
        fail("Transparent logo unavailable");
        continue;
      }
      try {
        const result = await patchStyle(d.guild, row, icons[i]);
        if (result.receipt) state.receipts[row.role.id] = result.receipt;
        if (result.error) {
          fail(result.error);
          if (result.error.includes("403") && !artwork.length) {
            for (const other of ready)
              if (
                (BigInt(row.role.permissions) ^
                  BigInt(row.patch.permissions!)) ===
                  (BigInt(other.role.permissions) ^
                    BigInt(other.patch.permissions!)) &&
                other.role.id !== row.role.id &&
                other.patch.permissions !== undefined &&
                !failed.some((f) => f.id === other.role.id)
              )
                failed.push({ id: other.role.id, message: "" });
            break;
          }
        }
        if (result.delay) {
          wait = result.delay;
          break;
        }
      } catch {
        fail("Could not verify Discord response");
      }
    }
    if (
      !(await append(db, folder, version + 1, {
        receipts: state.receipts,
        until: Date.now() + wait,
      }))
    )
      throw Error();
    return reply({ ...report, failed, wait });
  } catch {
    return reply(
      {
        error:
          "Could not verify Discord and the private update record. Review again to resume.",
      },
      503,
    );
  }
}
