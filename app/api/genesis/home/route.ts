import type { SeasonData } from "@/lib/season";
import { getCache } from "@vercel/functions";
import { memberWeek, type MemberWeek } from "@/lib/memberWeek";
import { readSnapshot } from "@/lib/readDynasty";
import { memberRelease, weeklyRelease } from "@/lib/genesisRelease";
import { createClient } from "@supabase/supabase-js";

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
  if (data.user_id !== user.id) {
    const { data: member, error } = await client
      .from("season_participants")
      .select("user_id")
      .eq("season_id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error || member?.user_id !== user.id) return denied();
  }
  const commissioner = weeklyRelease() && data.user_id === user.id;
  if (!weekly || !("season_data" in data) || !data.season_data)
    return Response.json({ id, commissioner }, { headers });
  const league = Number(process.env.GENESIS_LEAGUE_ID);
  const key = ["genesis-members", id, league, data.updated_at].join("/");
  let week: MemberWeek | null = null;
  try {
    const cache = getCache();
    week = (await cache.get(key).catch(() => null)) as MemberWeek | null;
    if (!week) {
      const snap = await readSnapshot(
        league,
        process.env.DYNASTY_API_KEY!.trim(),
        true,
      );
      week = memberWeek(data.season_data as SeasonData, snap, league);
      if (week) await cache.set(key, week, { ttl: 60 }).catch(() => {});
    }
  } catch {
    /* A coach can always use the original check-in while Dynasty refreshes. */
  }
  return Response.json({ id, updatedAt: data.updated_at, week }, { headers });
}
