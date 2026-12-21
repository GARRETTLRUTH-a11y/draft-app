import { memberRelease } from "./genesisRelease";
import { createClient } from "@supabase/supabase-js";

// Enforce both the caller's row permissions and Genesis membership before any shared cache read.
export async function memberAccess(request: Request, weekly = true) {
  const id = process.env.GENESIS_ROOM_ID?.trim();
  const auth = request.headers.get("authorization");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (
    !id ||
    !url ||
    !anon ||
    !memberRelease() ||
    !auth ||
    !/^Bearer \S+$/i.test(auth)
  )
    return null;
  const client = createClient(url, anon, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
  } = await client.auth.getUser(auth.slice(7));
  if (!user || user.is_anonymous) return null;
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
  if (data?.id !== id) return null;
  let playerName: string | undefined;
  if (weekly || data.user_id !== user.id) {
    const { data: member, error } = await client
      .from("season_participants")
      .select("user_id,player_name")
      .eq("season_id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error || member?.user_id !== user.id) {
      if (data.user_id !== user.id) return null;
    } else playerName = member.player_name;
  }
  return {
    id,
    data,
    userId: user.id,
    playerName,
    owner: data.user_id === user.id,
  };
}
