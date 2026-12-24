import type { SupabaseClient } from "@supabase/supabase-js";
import { weeklyRelease } from "./genesisRelease";
import { leagueServer } from "./leagueGuild";
import { readDiscord, snowflake } from "./pvpStream";
import { matchingThread, type Channel } from "./pvpTitleSync";
import { activeBatch, archiveGame, type Batch } from "./pvpArchive";
import type { GenesisPickMatchup as Game } from "./season";
import { readWagerRoom, replace } from "./wagerStore";
import { adminDB } from "./genesisStore";

export async function closeThread(g: Game, guild: string, bot: string) {
  if (
    !weeklyRelease() ||
    !snowflake(g.threadId) ||
    bot !== process.env.DISCORD_APPLICATION_ID?.trim()
  )
    return "skipped";
  const path = "/channels/" + g.threadId;
  const current: Channel | null = await readDiscord(path).catch((e) => {
    if (e instanceof Error && e.message === "Discord read failed 404")
      return null;
    throw e;
  });
  if (!current) return "skipped";
  if (
    !matchingThread(g, current, guild, bot) ||
    current.thread_metadata?.locked !== false
  )
    return "skipped";
  if (current.thread_metadata.archived === true) return "archived";
  if (current.thread_metadata.archived !== false) return "skipped";
  const response = await fetch("https://discord.com/api/v10" + path, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
      "X-Audit-Log-Reason": "Genesis%20completed%20PvP%20week",
    },
    body: JSON.stringify({ archived: true }),
    redirect: "error",
    signal: AbortSignal.timeout(4000),
    cache: "no-store",
  });
  if (response.status === 404) return "skipped";
  if (!response.ok) throw Error("Archive unavailable");
  const saved: Channel = await response.json();
  if (
    !matchingThread(g, saved, guild, bot) ||
    saved.thread_metadata?.archived !== true ||
    saved.thread_metadata.locked !== false
  )
    throw Error("Archive unconfirmed");
  return "archived";
}
export function due(b?: Batch, now = Date.now()) {
  return !!b?.pending.length && b.retryAt <= now;
}
// The first pass runs after the weekly publisher returns. The existing
// minute watcher retries only unfinished work, after a grace period.
export async function archivePending(
  database?: SupabaseClient,
  trigger?: string,
) {
  if (!weeklyRelease()) return;
  try {
    const db = database ?? adminDB();
    const room = (await readWagerRoom(db))?.season_data;
    if (!room) return;
    const b = activeBatch(room);
    if (!b?.pending.length || (trigger ? trigger !== b.trigger : !due(b)))
      return;
    const bot = process.env.DISCORD_APPLICATION_ID!.trim(),
      guild = await leagueServer();
    if (!guild) return;
    const deferred: string[] = [],
      archived: string[] = [],
      skipped: string[] = [];
    const deadline = Date.now() + 18000;
    for (const id of new Set(b.pending)) {
      if (Date.now() >= deadline) break;
      const game = archiveGame(room, b, id);
      if (!game) {
        skipped.push(id);
        continue;
      }
      try {
        const status = await closeThread(game, guild, bot);
        (status === "archived" ? archived : skipped).push(id);
      } catch {
        // Rotate a failing thread behind the remaining work so one permission
        // failure cannot starve other matchups. Respect Discord's rate limits.
        deferred.push(id);
        break;
      }
    }
    for (let n = 0; n < 3; n++) {
      const row = await readWagerRoom(db);
      if (!row) break;
      const live = activeBatch(row.season_data);
      if (!live || live.trigger !== b.trigger || live.attempts !== b.attempts)
        return;
      const pending = live.pending
        .filter(
          (id) =>
            !archived.includes(id) &&
            !skipped.includes(id) &&
            !deferred.includes(id),
        )
        .concat(deferred);
      const attempts = live.attempts + 1;
      const giveUp =
        attempts >=
        Math.max(8, live.pending.length + live.archived + live.skipped + 3);
      const next = {
        ...live,
        archived: live.archived + archived.length,
        skipped: live.skipped + skipped.length + (giveUp ? pending.length : 0),
        attempts,
        retryAt: Date.now() + Math.min(900000, 60000 * 2 ** (attempts - 1)),
        pending: giveUp ? [] : pending,
      };
      if (await replace(db, row, { ...row.season_data, pvpArchive: next })) {
        console.info("Genesis PvP archive", {
          archived: next.archived,
          pending: next.pending.length,
          skipped: next.skipped,
        });
        return;
      }
    }
  } catch {
    console.warn("Genesis PvP archive deferred");
  }
}
