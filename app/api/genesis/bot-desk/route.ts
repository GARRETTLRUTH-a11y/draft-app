import { randomUUID } from "node:crypto";
import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom } from "@/lib/genesisRelease";
import { adminDB } from "@/lib/genesisStore";
import {
  config,
  saveConfig,
  casebook,
  change,
  deliveries,
} from "@/lib/botStore";
import { kinds, validOptions } from "@/lib/botDesk";
import { snapshot, squad } from "@/lib/botWork";
import { validId } from "@/lib/discordActivity";
import { readSeats } from "@/lib/roleTracker";
import { setProtection } from "@/lib/discordInvites";
import { channels } from "@/lib/discordMonitor";
import type { SeasonData } from "@/lib/season";
export const maxDuration = 45;
const send = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", Vary: "Authorization" },
  });
const fail = (error: string, status = 400) => send({ error }, status);
async function handle(req: Request) {
  try {
    const auth = await memberAccess(req, false);
    if (!auth?.owner || auth.id !== genesisRoom)
      return fail("Commissioner access required.", 403);
    const db = adminDB();
    const cfg = await config(db);
    let cases = false;
    if (req.method === "POST") {
      if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
        return fail("JSON required.", 415);
      const raw = await req.text();
      if (raw.length > 7500) return fail("Request too long.", 413);
      const b = JSON.parse(raw);
      if (b.action === "save") {
        if (!validOptions(b.options) || !Number.isInteger(b.version))
          return fail("Review your settings.");
        if (b.version !== cfg.version)
          return fail("Settings changed. Refresh before saving.", 409);
        if (
          b.options.newsChannel !== cfg.options.newsChannel &&
          !(await channels()).some((c) => c.id === b.options.newsChannel)
        )
          return fail("Choose a Genesis channel.");
        if (!(await saveConfig(db, cfg.version, b.options)))
          return fail("Another save occurred. Refresh before retrying.", 409);
        if (b.options.invites !== cfg.options.invites) {
          try {
            await setProtection(b.options.invites);
          } catch {
            await saveConfig(db, cfg.version + 1, cfg.options);
            return fail(
              "Could not confirm the Discord invite rule. Refresh and check Discord before retrying.",
              503
            );
          }
        }
        return send(await config(db));
      }
      const text = typeof b.text === "string" ? b.text.trim() : "";
      if (text.length > 700) return fail("Keep notes within 700 characters.");
      if (b.action === "log") {
        if (!validId(b.who) || !text || !kinds.includes(b.kind))
          return fail("Select a coach, action and reason.");
        const room = await squad(db),
          seats = await readSeats(db, room);
        const s = seats.find((x) => x.discord === b.who);
        const player = room.players.find((x) => x.id === s?.player);
        if (!s || !player)
          return fail("No current verified coach for that entry.");
        const id = randomUUID();
        await change(db, "cases", (c) => {
          c.entries.unshift({
            id,
            who: b.who,
            name: player.name + " · " + s.team,
            kind: b.kind,
            text,
            at: Date.now(),
          });
          return true;
        });
      } else if (
        ["close", "reopen", "reply"].includes(b.action) &&
        validId(b.id)
      ) {
        const updated = await change(db, "cases", (c) => {
          const t = c.tickets.find((x) => x.id === b.id);
          if (!t) return false;
          if (b.action === "reply") {
            if (t.closed || !text || t.replies.length >= 40) return false;
            t.replies.push({
              id: randomUUID(),
              by: "commissioner",
              text,
              at: Date.now(),
            });
          } else t.closed = b.action === "close";
          return true;
        });
        if (!updated) return fail("Check ticket status and reply length.");
      } else return fail("Unknown action.");
      cases = true;
    }
    const section = new URL(req.url).searchParams.get("section");
    if (cases || section === "cases") {
      const records = await casebook(db);
      if (cases) return send({ cases: records });
      const room = await squad(db),
        people = await readSeats(db, room);
      return send({
        cases: records,
        roster: people
          .filter((p) => p.discord)
          .map((p) => ({
            id: p.discord,
            label:
              room.players.find((x) => x.id === p.player)?.name +
              " · " +
              p.team,
          })),
      });
    }
    if (section === "review") {
      // Exclude career history, wagers and media from on-demand reviews.
      const { data, error } = await db
        .from("seasons")
        .select(
          "players:season_data->players,discordTeamRoleIds:season_data->discordTeamRoleIds,currentWeek:season_data->currentWeek,seasonYear:season_data->seasonYear,periodLabel:season_data->periodLabel,readyPlayerIdsByWeek:season_data->readyPlayerIdsByWeek,extensionRequests:season_data->extensionRequests,advanceWindow:season_data->advanceWindow,cpuTerms:season_data->cpuTerms,matchups:season_data->genesisPicks->matchups"
        )
        .eq("id", genesisRoom)
        .single();
      if (error || !Array.isArray(data?.players)) throw Error();
      const room = {
        ...data,
        genesisPicks: { matchups: data.matchups || [] },
      } as unknown as SeasonData;
      return send({
        snapshot: await snapshot(db, room, cfg.options),
      });
    }
    return send({ ...cfg, deliveries: (await deliveries(db)).slice(0, 10) });
  } catch {
    return fail(
      "Unable to verify the latest Discord data. Refresh before retrying.",
      503
    );
  }
}
export const GET = handle;
export const POST = handle;
