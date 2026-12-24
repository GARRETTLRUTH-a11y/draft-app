import { after } from "next/server";
import { refreshBoard } from "@/lib/readyNotice";
import { audit } from "@/lib/opsJournal";
import { createClient } from "@supabase/supabase-js";
import { memberAccess } from "@/lib/memberAccess";
import { replace } from "@/lib/wagerStore";
import { cpuAt, setCpu } from "@/lib/autopilot";
import { genesisRoom } from "@/lib/genesisRelease";
import type { SeasonData } from "@/lib/season";
import { teamKey } from "@/lib/dynasty";

export async function POST(request: Request) {
  const access = await memberAccess(request);
  if (
    !access?.owner ||
    access.id !== genesisRoom ||
    !("season_data" in access.data)
  )
    return new Response(null, { status: 403 });
  const body = await request.json().catch(() => null);
  if (
    !body ||
    typeof body.enabled !== "boolean" ||
    typeof body.team !== "string" ||
    !teamKey(body.team)
  )
    return new Response(null, { status: 400 });
  const room = access.data.season_data as SeasonData;
  const team = body.team.trim();
  const matches = room.players.filter((p) => teamKey(p.team) === teamKey(team));
  if (
    room.seasonYear !== body.year ||
    room.currentWeek !== body.stage ||
    matches.length !== 1 ||
    matches[0].id !== body.player ||
    body.version !== access.data.updated_at ||
    cpuAt(room, team, room.currentWeek) === body.enabled
  )
    return new Response(null, { status: 409 });
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const ok = await replace(
    db,
    { season_data: room, updated_at: access.data.updated_at },
    setCpu(room, team, body.enabled),
  );
  if (ok)
    after(async () => {
      await refreshBoard(db, room);
    });
  if (ok)
    await audit(room, team + " · autopilot " + (body.enabled ? "on" : "off"));
  return new Response(null, { status: ok ? 204 : 409 });
}
