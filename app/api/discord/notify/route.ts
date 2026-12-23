import { realMessage } from "@/lib/advancePlan";
import { createClient } from "@supabase/supabase-js";
import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom, memberRelease } from "@/lib/genesisRelease";
import { postReady } from "@/lib/readyNotice";
import type { SeasonData } from "@/lib/season";
import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabaseClient";
import { buildDiscordMessage } from "@/lib/discordMessages";
import { sendDiscordMessage } from "@/lib/discordSend";
import type { DiscordNotifyPayload } from "@/lib/discord";

export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.replace(/^Bearer\s+/i, "");

  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: DiscordNotifyPayload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (
    payload?.type === "ready" &&
    (!payload.seasonId || payload.seasonId === genesisRoom)
  ) {
    if (!memberRelease())
      return NextResponse.json({ ok: false }, { status: 403 });
    const member = await memberAccess(request);
    if (!member || member.id !== genesisRoom || !("season_data" in member.data))
      return NextResponse.json({ ok: false }, { status: 403 });
    const room = member.data.season_data as SeasonData;
    const player = room.players.find(
      (p) => p.team === payload.team && p.name === payload.playerName,
    );
    if (
      !player ||
      room.currentWeek !== payload.week ||
      (payload.year !== undefined && payload.year !== room.seasonYear)
    )
      return NextResponse.json({ ok: false }, { status: 409 });

    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    if (
      !member.owner &&
      member.playerName?.toLowerCase() !== player.name.toLowerCase()
    ) {
      const { data } = await db
        .from("season_participants")
        .select("is_co_admin")
        .eq("season_id", genesisRoom)
        .eq("user_id", member.userId)
        .maybeSingle();
      if (!data?.is_co_admin)
        return NextResponse.json({ ok: false }, { status: 403 });
    }
    // Only announce a saved check-in. Derive all displayed fields from the room.
    const notice = await postReady(db, room, player.id);
    const status =
      notice === "pending" ? 503 : notice === "skipped" ? 409 : 200;
    return NextResponse.json({ ok: status === 200, notice }, { status });
  }

  const { data: userData, error: authError } =
    await supabase.auth.getUser(token);
  if (authError || !userData.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (payload?.type==="nudge" && (typeof payload.plannedAdvanceTime!=="string" || !realMessage(payload.plannedAdvanceTime)))
    return NextResponse.json({error:"Set an advance time or a custom message first."},{status:422});
  const message = buildDiscordMessage(payload);
  if (!message) {
    return NextResponse.json(
      { error: "Invalid notification payload." },
      { status: 400 },
    );
  }

  const result = await sendDiscordMessage(message);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
