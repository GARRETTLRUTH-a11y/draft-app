import { getCache } from "@vercel/functions";
import type { SupabaseClient } from "@supabase/supabase-js";
import { latest } from "./genesisStore";
import { boardKey, selectBoard, type BoardPost } from "./rtaBoard";
import { leagueServer } from "./leagueGuild";
import { discoverWeekChannels } from "./discordWeekChannels";
import { snowflake } from "./pvpStream";
import type { SeasonData } from "./season";

type Post = BoardPost & { pinned?: boolean; type?: number; timestamp: string };
export async function inspectAdvance(db: SupabaseClient, room: SeasonData) {
  const app = process.env.DISCORD_APPLICATION_ID?.trim(),
    token = process.env.DISCORD_BOT_TOKEN?.trim(),
    channel = process.env.DISCORD_CHANNEL_ID?.trim();
  if (!snowflake(app) || !snowflake(channel) || !token) return;
  const cache = getCache(),
    key = "advance-history-check/" + channel + "/" + boardKey(room);
  if (await cache.get(key)) return;
  const guild = await leagueServer();
  if (!guild || (await discoverWeekChannels(guild, token)).advance !== channel)
    return;
  const msg = (
    await latest<{ message?: string }>(
      db,
      "rta-board/" + channel + "/" + boardKey(room),
    )
  ).value?.message;
  if (!snowflake(msg)) return;
  const read = async (suffix: string) => {
    const res = await fetch(
      "https://discord.com/api/v10/channels/" + channel + "/messages" + suffix,
      {
        headers: { Authorization: "Bot " + token },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!res.ok) throw Error("Advance history unavailable");
    return res.json();
  };
  const current: Post = await read("/" + msg);
  if (
    current.id !== msg ||
    !current.content?.includes("\n**RTA · ") ||
    !selectBoard([current], room, app, channel)
  )
    return;
  let before = msg,
    older = 0,
    pinned = 0,
    others = 0;
  for (let i = 0; i < 12; i++) {
    const page: Post[] = await read("?limit=100&before=" + before);
    if (
      !Array.isArray(page) ||
      page.some(
        (p) =>
          p.channel_id !== channel ||
          !snowflake(p.id) ||
          BigInt(p.id) >= BigInt(before),
      )
    )
      return;
    older += page.length;
    pinned += page.filter((p) => p.pinned).length;
    others += page.filter((p) => p.author?.id !== app).length;
    if (page.length < 100) break;
    before = page[page.length - 1].id;
  }
  console.info(
    "Genesis advance inventory",
    JSON.stringify({ older, pinned, others }),
  );
  await cache.set(key, true, { ttl: 86400 });
}
