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
    const directory = await liveDirectory(db, room);
    return reply(
      access.owner ? { ...directory, revision: revision(room) } : directory,
    );
  } catch {
    return reply({ error: "Coach contacts unavailable. Try refreshing." }, 503);
  }
}

import { revision, updateProfile } from "@/lib/contactEdits";
import { saveSeason } from "@/lib/saveSeason";
import { ReviewError } from "@/lib/dynasty";
export async function PUT(request: Request) {
  try {
    const access = await memberAccess(request);
    if (
      !access?.owner ||
      !("season_data" in access.data) ||
      !access.data.season_data
    )
      return reply({ error: "Only the commissioner can edit contacts." }, 403);
    if (
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return reply({}, 415);
    const body = await request.json().catch(() => null);
    const room = access.data.season_data as SeasonData;
    if (body?.revision !== revision(room))
      return reply(
        { error: "Contacts changed. Reopen the editor and try again." },
        409,
      );
    const next = updateProfile(room, body.id, body.changes);
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const saved = await saveSeason(
      db,
      access.id,
      next,
      undefined,
      access.data.updated_at,
    );
    if (saved.error)
      return reply({ error: "The league updated. Retry your save." }, 409);
    return reply({ ok: true });
  } catch (e) {
    return e instanceof ReviewError
      ? reply({ error: e.message }, 422)
      : reply({ error: "Save failed. Check contacts before retrying." }, 503);
  }
}
