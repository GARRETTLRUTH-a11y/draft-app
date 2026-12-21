import { createClient } from "@supabase/supabase-js";
import { isGenesisPreview } from "@/lib/previewScope";
import { reply } from "@/lib/previewRoom";
import { identity, assigned } from "@/lib/coachAccess";
import {
  verifyPreview,
  privateReply,
  handleInteraction,
  type Interaction,
} from "@/lib/discordInteractions";
import { getPause } from "@/lib/previewControls";
import { readOperations, writeOperations } from "@/lib/roomStore";
import { importBoard } from "@/lib/roomDraft";
import { readSnapshot } from "@/lib/readDynasty";
import { roomConsole } from "@/lib/roomConsole";
import { ReviewError } from "@/lib/dynasty";
import type { SeasonData } from "@/lib/season";

// Optional test application only. No bot token, outgoing REST requests,
// production key fallback or ambient commissioner privilege.
export async function POST(request: Request) {
  const env = process.env;
  const app = env.GENESIS_TEST_DISCORD_APPLICATION_ID?.trim();
  const key = env.GENESIS_TEST_DISCORD_PUBLIC_KEY?.trim(),
    guild = env.GENESIS_TEST_DISCORD_GUILD_ID?.trim();
  if (
    !isGenesisPreview() ||
    !app ||
    !/^\d{16,20}$/.test(app) ||
    app === env.DISCORD_APPLICATION_ID?.trim() ||
    !key ||
    key.toLowerCase() === env.DISCORD_PUBLIC_KEY?.trim().toLowerCase() ||
    !guild ||
    !/^\d{16,20}$/.test(guild)
  )
    return reply({}, 404);
  const raw = await request.text();
  if (raw.length > 64000 || !verifyPreview(request.headers, raw, key))
    return reply({}, 401);
  let event: Interaction;
  try {
    event = JSON.parse(raw);
  } catch {
    return reply({}, 400);
  }
  if (event?.type === 1) {
    console.log("Genesis Discord signed verification received");
    return reply({ type: 1 });
  }
  if (event?.application_id !== app) return reply({}, 403);
  const user = event?.member?.user?.id;
  if (!user || event.guild_id !== guild || !/^\d{16,20}$/.test(event.id))
    return reply({}, 403);
  if (event.type === 2 && event.data?.name === "ping") {
    console.log("Genesis Discord test ping received");
    return reply(
      privateReply(
        "Pong! Genesis Testing is connected. No league changes made.",
      ),
    );
  }
  const id = env.GENESIS_ROOM_ID?.trim(),
    league = Number(env.GENESIS_LEAGUE_ID),
    apiKey = env.DYNASTY_API_KEY?.trim();
  if (!id || !apiKey || !Number.isSafeInteger(league) || league <= 0)
    return reply({}, 503);
  try {
    const account = identity(id, user, user);
    const admin = createClient(
      env.NEXT_PUBLIC_SUPABASE_URL!,
      env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const { data } = await admin
      .from("seasons")
      .select("season_data")
      .eq("id", id)
      .maybeSingle();
    if (!data?.season_data) return reply({}, 503);
    const room = data.season_data as SeasonData;
    const scope = { room, id, league };
    const state = await readOperations(scope);
    const coach = assigned(room, state.data, account.code);
    if (!coach)
      return reply(
        privateReply(
          "Ask the commissioner to approve your linked coach account.",
        ),
      );
    const [snapshot, paused] = await Promise.all([
      readSnapshot(league, apiKey, true),
      getPause(scope, "picks").catch(() => -1),
    ]);
    const run = roomConsole(
      room,
      state.data,
      importBoard(room),
      snapshot,
      league,
    );
    const result = handleInteraction(
      run,
      state.data,
      user,
      coach.id,
      !!paused,
      event,
    );
    if (result.next) await writeOperations(scope, result.next, state.etag);
    return reply(result.response);
  } catch (e) {
    return reply(
      privateReply(
        e instanceof ReviewError
          ? e.message
          : "Could not confirm the update. Check the preview before retrying.",
      ),
    );
  }
}
