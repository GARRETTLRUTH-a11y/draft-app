import { finalsKey } from "@/lib/wagerStore";
import type { SeasonData } from "@/lib/season";
import { getCache } from "@vercel/functions";
import { weeklyBundle, coachWeek, type WeeklyBundle } from "@/lib/memberWeek";
import { PVP_PARENT_CHANNEL_ID } from "@/lib/discordPvpThreads";

import { readSnapshot } from "@/lib/readDynasty";
import { memberRelease, weeklyRelease } from "@/lib/genesisRelease";
import { createClient } from "@supabase/supabase-js";

// Resolve the original PvP channel once per cache window. Never use the test server.
async function leagueServer() {
  try {
    const cache = getCache();
    const key = "genesis-pvp-server/" + PVP_PARENT_CHANNEL_ID;
    const cached = await cache.get(key).catch(() => null);
    if (typeof cached === "string") return cached;
    const response = await fetch(
      "https://discord.com/api/v10/channels/" + PVP_PARENT_CHANNEL_ID,
      {
        headers: {
          Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(2500),
      },
    );
    if (!response.ok) return;
    const { guild_id, id } = await response.json();
    if (
      id !== PVP_PARENT_CHANNEL_ID ||
      typeof guild_id !== "string" ||
      !/^\d{16,21}$/.test(guild_id) ||
      guild_id === "1584385921405554800"
    )
      return;
    await cache.set(key, guild_id, { ttl: 21600 }).catch(() => {});
    return guild_id;
  } catch {
    return;
  }
}

// Resolve the private home room only for members who can already read it.
export async function GET(request: Request) {
  const id = process.env.GENESIS_ROOM_ID?.trim();
  const auth = request.headers.get("authorization");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const headers = { "Cache-Control": "private, no-store" };
  const denied = () => new Response(null, { status: 404, headers });
  if (
    !id ||
    !url ||
    !anon ||
    !memberRelease() ||
    !auth ||
    !/^Bearer \S+$/i.test(auth)
  )
    return denied();
  const client = createClient(url, anon, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
  } = await client.auth.getUser(auth.slice(7));
  if (!user || user.is_anonymous) return denied();
  const weekly = new URL(request.url).searchParams.get("weekly") === "1";
  const { data } = weekly
    ? await client
        .from("seasons")
        .select("id,user_id,season_data,updated_at")
        .eq("id", id)
        .maybeSingle()
    : await client
        .from("seasons")
        .select("id,user_id,updated_at")
        .eq("id", id)
        .maybeSingle();
  if (data?.id !== id) return denied();
  let playerName: string | undefined;
  if (weekly || data.user_id !== user.id) {
    const { data: member, error } = await client
      .from("season_participants")
      .select("user_id,player_name")
      .eq("season_id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error || member?.user_id !== user.id) {
      if (data.user_id !== user.id) return denied();
    } else playerName = member.player_name;
  }
  const commissioner = weeklyRelease() && data.user_id === user.id;
  if (!weekly || !("season_data" in data) || !data.season_data)
    return Response.json({ id, commissioner }, { headers });
  const league = Number(process.env.GENESIS_LEAGUE_ID);
  const server = leagueServer();
  const key = ["genesis-week-v2", id, league, data.updated_at].join("/");
  let bundle: WeeklyBundle | null = null;
  try {
    const cache = getCache();
    bundle = (await cache.get(key).catch(() => null)) as WeeklyBundle | null;
    if (!bundle) {
      const snap = await readSnapshot(
        league,
        process.env.DYNASTY_API_KEY!.trim(),
        true,
      );
      bundle = weeklyBundle(data.season_data as SeasonData, snap, league);
      if (bundle) {
        await cache.set(key, bundle, { ttl: 60 }).catch(() => {});
        const finals = bundle.games.filter((game) => game.final);
        if (finals.length)
          await cache
            .set(finalsKey(data.season_data as SeasonData), finals, {
              ttl: 86400,
            })
            .catch(() => {});
      }
    }
  } catch {
    /* A coach can always use the original check-in while Dynasty refreshes. */
  }
  const week = bundle
    ? coachWeek(bundle, data.season_data as SeasonData, playerName)
    : null;
  return Response.json(
    { id, updatedAt: data.updated_at, week, guild: await server },
    { headers },
  );
}
