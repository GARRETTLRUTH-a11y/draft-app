import { createClient } from "@supabase/supabase-js";
import { memberAccess } from "@/lib/memberAccess";
import { liveDirectory } from "@/lib/coachDirectory";
import type { SeasonData } from "@/lib/season";
const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(request: Request) {
  try {
    const access = await memberAccess(request);
    if (!access || !("season_data" in access.data) || !access.data.season_data)
      return reply({ error: "Sign in to Genesis." }, 401);
    const room = access.data.season_data as SeasonData;
    if (
      !access.owner &&
      !room.players.some((p) => p.team && p.name === access.playerName)
    )
      return reply(
        { error: "Claim your current Genesis team to see contacts." },
        403,
      );
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    return reply(await liveDirectory(db, room));
  } catch {
    return reply({ error: "Coach contacts unavailable. Try refreshing." }, 503);
  }
}
