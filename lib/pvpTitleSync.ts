import { getCache } from "@vercel/functions";
import {
  PVP_PARENT_CHANNEL_ID,
  renameGenesisPvpThread,
} from "./discordPvpThreads";
import { leagueServer } from "./leagueGuild";
import { readDiscord, snowflake } from "./pvpStream";
import { markedTitle, marker, titleGames } from "./pvpTitles";
import type { GenesisPickMatchup as Game, SeasonData } from "./season";
import { weeklyRelease } from "./genesisRelease";

export type Channel = {
  id: string;
  name: string;
  parent_id: string;
  guild_id: string;
  type: number;
  owner_id: string;
  thread_metadata?: { archived?: boolean; locked?: boolean };
};
export function matchingThread(
  g: Game,
  c: Channel,
  guild: string,
  bot: string,
) {
  if (
    !snowflake(guild) ||
    !snowflake(bot) ||
    !snowflake(g.threadId) ||
    c.id !== g.threadId ||
    c.parent_id !== PVP_PARENT_CHANNEL_ID ||
    c.guild_id !== guild ||
    c.owner_id !== bot ||
    ![11, 12].includes(c.type) ||
    !c.thread_metadata ||
    !c.name
  )
    return null;
  // Only change the status prefix. Keep the original star, matchup, and custom title text.
  const clean = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (
    ![g.awayTeam, g.homeTeam].every(
      (t) => clean(t) && clean(c.name).includes(clean(t)),
    )
  )
    return null;
  return true;
}
export function safeTitle(
  g: Game,
  c: Channel,
  guild: string,
  bot: string,
  highlight = false,
) {
  if (
    !matchingThread(g, c, guild, bot) ||
    c.thread_metadata?.archived !== false ||
    c.thread_metadata?.locked
  )
    return null;
  return markedTitle(g, c.name, highlight);
}
export async function syncTitles(
  room: SeasonData,
  manualId?: string,
  highlightThread?: string,
) {
  const games = titleGames(room).filter((g) => !manualId || g.id === manualId);
  const result = { updated: 0, verified: 0, finals: 0, pending: 0 };
  if (!games.length || !weeklyRelease()) return result;
  const cache = getCache();
  const app = process.env.DISCORD_APPLICATION_ID!.trim();
  const guild = await leagueServer();
  if (!guild) return { ...result, pending: games.length };
  const sync = async (g: Game) => {
    const key = "genesis-pvp-title-v2/" + g.threadId;
    const expected = marker(g);
    if (!manualId && (await cache.get(key).catch(() => null)) === expected)
      return;
    try {
      if (!snowflake(g.threadId)) throw Error();
      const channel = await readDiscord("/channels/" + g.threadId);
      const title = safeTitle(
        g,
        channel,
        guild,
        app,
        highlightThread === g.threadId,
      );
      if (!title) throw Error();
      if (channel.name !== title) {
        if (!(await renameGenesisPvpThread(g.threadId, title))) throw Error();
        const saved = await readDiscord("/channels/" + g.threadId);
        if (
          saved.name !== title ||
          safeTitle(g, saved, guild, app, highlightThread === g.threadId) !==
            title
        )
          throw Error();
        result.updated++;
      }
      if (expected === "final") result.finals++;
      result.verified++;
      await cache.set(key, expected, { ttl: 600 }).catch(() => {});
    } catch {
      result.pending++;
    }
  };
  for (let i = 0; i < games.length; i += 4)
    await Promise.all(games.slice(i, i + 4).map(sync));
  return result;
}
