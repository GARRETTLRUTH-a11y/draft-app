import { after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { genesisRoom, memberRelease } from "@/lib/genesisRelease";
import { PVP_PARENT_CHANNEL_ID } from "@/lib/discordPvpThreads";
import {
  commitWager,
  readWagerRoom,
  retryWager,
  syncWager,
} from "@/lib/wagerStore";
import { genesisAvailableBankroll } from "@/lib/pickLedger";
import { wagerClosed } from "@/lib/weeklyWager";
import { plays } from "@/lib/playerWeek";

function fail(error: string, status = 400) {
  return Response.json({ error }, { status });
}
export async function POST(request: Request) {
  if (!memberRelease()) return new Response(null, { status: 404 });
  const auth = request.headers.get("authorization");
  if (!auth?.match(/^Bearer \S+$/i))
    return fail("Sign in to make a pick.", 401);
  try {
    const payload = await request.json().catch(() => null);
    if (
      !payload ||
      typeof payload.matchupId !== "string" ||
      !Number.isFinite(payload.awayLine) ||
      (payload.side !== "away" && payload.side !== "home") ||
      !Number.isSafeInteger(payload.wager) ||
      payload.wager < 1 ||
      !(payload.revision === null || typeof payload.revision === "string")
    )
      return fail("Check the team, line and whole-dollar wager.");
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const {
      data: { user },
      error,
    } = await db.auth.getUser(auth.slice(7));
    if (error || !user || user.is_anonymous) return fail("Sign in again.", 401);
    const [person, link, row] = await Promise.all([
      db
        .from("season_participants")
        .select("player_name")
        .eq("season_id", genesisRoom)
        .eq("user_id", user.id)
        .maybeSingle(),
      db
        .from("discord_links")
        .select("discord_user_id,discord_username")
        .eq("user_id", user.id)
        .maybeSingle(),
      readWagerRoom(db),
    ]);
    const playerName = person.data?.player_name;
    const discordUserId = link.data?.discord_user_id;
    if (!row || !playerName) return fail("Claim your team first.", 403);
    if (
      !discordUserId ||
      !/^\d{16,21}$/.test(discordUserId) ||
      discordUserId !== payload.viewer
    )
      return fail("Verify your Discord link and refresh.", 403);
    const room = row.season_data;
    const team = room.players.find(
      (p) => p.name.trim().toLowerCase() === playerName.trim().toLowerCase(),
    )?.team;
    const m = room.genesisPicks?.matchups.find(
      (m) => m.id === payload.matchupId,
    );
    if (!m || wagerClosed(room, m) || !/^\d{16,21}$/.test(m.threadId))
      return fail("This matchup is unavailable or closed.", 409);
    if (!team || plays(team, m.awayTeam, m.homeTeam))
      return fail("You must have a team outside this game.", 403);
    // Never accept a thread, spread, coach, or account assignment from the browser.
    const channel = await fetch(
      "https://discord.com/api/v10/channels/" + m.threadId,
      {
        headers: {
          Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(3500),
      },
    );
    const thread = channel.ok ? await channel.json() : null;
    if (
      thread?.id !== m.threadId ||
      thread.parent_id !== PVP_PARENT_CHANNEL_ID ||
      thread.guild_id === "1584385921405554800"
    )
      return fail(
        "Could not verify the game thread. Try again in Discord.",
        503,
      );
    const saved = await commitWager(
      db,
      row,
      {
        discordUserId,
        discordUsername: link.data?.discord_username || playerName,
        playerName,
        team,
      },
      payload,
    );
    if (saved.error) return fail(saved.error, 409);
    const synced = await syncWager(db, m.id);
    if (!synced) after(() => retryWager(db, m.id));
    return Response.json({
      pick: saved.pick,
      synced,
      available: genesisAvailableBankroll(saved.data, discordUserId),
    });
  } catch {
    return fail(
      "Unable to confirm the pick. Check My picks before retrying.",
      503,
    );
  }
}
