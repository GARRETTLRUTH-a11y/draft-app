import { getCache } from "@vercel/functions";
import { genesisRoom } from "./genesisRelease";
import { titleGames } from "./pvpTitles";
import { readDiscord, snowflake, verifyThread } from "./pvpStream";
import { syncGenesisStarterButtons } from "./genesisPicks";
import { readWagerRoom } from "./wagerStore";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SeasonData } from "./season";
export async function updateHeaders(db: SupabaseClient, room: SeasonData) {
  const cache = getCache();
  for (const g of titleGames(room)) {
    if (
      !snowflake(g.starterMessageId) ||
      !["locked", "open"].includes(g.status)
    )
      continue;
    const key = "pvp-commish-v1/" + g.starterMessageId;
    try {
      if (await cache.get(key)) continue;
      await verifyThread(g);
      const msg = await readDiscord(
        "/channels/" + g.threadId + "/messages/" + g.starterMessageId,
      );
      if (
        msg.id !== g.starterMessageId ||
        msg.author?.id !== process.env.DISCORD_APPLICATION_ID?.trim() ||
        msg.channel_id !== g.threadId
      )
        continue;
      const ids: string[] =
        msg.components?.flatMap((r: { components: { custom_id: string }[] }) =>
          r.components.map((c) => c.custom_id),
        ) ?? [];
      if (
        !ids.includes("gr:sim:" + g.id) ||
        !ids.includes("gr:force:" + g.id)
      ) {
        if (
          !ids.some((id) =>
            id?.startsWith("genesis_pick:" + genesisRoom + ":" + g.id + ":"),
          )
        )
          continue;
        const row = await readWagerRoom(db);
        const latest =
          row &&
          titleGames(row.season_data).find(
            (m) =>
              m.id === g.id &&
              m.starterMessageId === g.starterMessageId &&
              m.threadId === g.threadId,
          );
        if (
          !latest ||
          !(await syncGenesisStarterButtons(genesisRoom, latest)).ok
        )
          continue;
      }
      await cache.set(key, true, { ttl: 86400 });
    } catch {
      console.warn("Genesis PvP controls pending");
    }
  }
}
