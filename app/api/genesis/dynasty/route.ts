import { createClient } from "@supabase/supabase-js";
import { DynastyClient, DynastyApiError } from "cfb27-dynasty";
import { createHash } from "node:crypto";
import { applyReview, reviewDynasty, ReviewError } from "@/lib/dynasty";
import { formatWeekLabel, type SeasonData } from "@/lib/season";
import { supabase } from "@/lib/supabaseClient";

function reply(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const token = /^Bearer (\S+)$/i.exec(
    request.headers.get("authorization") || "",
  )?.[1];
  if (!token) return reply({ error: "Sign in again." }, 401);
  const id = process.env.GENESIS_ROOM_ID?.trim();
  const body = await request.json().catch(() => null);
  if (!id || body?.seasonId !== id)
    return reply({ error: "Room is not connected." }, 404);
  if (body.action !== "review" && body.action !== "apply")
    return reply({ error: "Unknown action." }, 400);
  const { data: auth, error } = await supabase.auth.getUser(token);
  if (error || !auth.user) return reply({ error: "Sign in again." }, 401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secret)
    return reply({ error: "Room storage is unavailable." }, 503);
  const admin = createClient(url, secret);
  const { data: row } = await admin
    .from("seasons")
    .select("season_data,updated_at")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (!row)
    return reply({ error: "Only this room’s commissioner can sync." }, 403);
  const expectedLeague = Number(process.env.GENESIS_LEAGUE_ID);
  const apiKey = process.env.DYNASTY_API_KEY?.trim();
  if (!apiKey)
    return reply(
      {
        error:
          "Add DYNASTY_API_KEY in the cfb-draft Vercel settings and redeploy.",
      },
      503,
    );
  const room = row.season_data as SeasonData;
  const conflict = () =>
    reply(
      {
        error:
          "The room or Dynasty changed. Tap Refresh at the top of the room, then review again.",
      },
      409,
    );
  if (!row.updated_at || row.updated_at !== body.updatedAt) return conflict();
  try {
    const api = new DynastyClient({
      apiKey,
      maxRetries: 0,
      timeoutMs: 8500,
      etagCache: false,
      fetch: (input, init) =>
        fetch(input, { ...init, redirect: "error", cache: "no-store" }),
    });
    const league = await api.getLeague();
    if (league.league_id !== expectedLeague)
      throw new ReviewError("Use the Genesis 27 league key.");
    const [members, schedule, standings] = await Promise.all([
      api.listMembers({ period: "current" }),
      api.listSchedule({ user_games: true }),
      api.listStandings({ period: "current" }).catch(() => null),
    ]);
    const review = reviewDynasty(
      room,
      formatWeekLabel(room.currentWeek),
      league,
      members,
      schedule,
      standings,
      expectedLeague,
    );
    const revision = createHash("sha256")
      .update(JSON.stringify([row.updated_at, review]))
      .digest("hex");
    if (body.action === "review") return reply({ review, revision });
    if (process.env.VERCEL_ENV === "preview")
      return reply({ error: "Preview is read-only." }, 403);
    if (body.revision !== revision) return conflict();
    const s = body.selection;
    if (
      !Array.isArray(s?.ready) ||
      !s.ready.every(Number.isInteger) ||
      typeof s.ratings !== "boolean" ||
      typeof s.schedule !== "boolean"
    )
      return reply({ error: "Review selections." }, 400);
    const next = applyReview(room, review, s);
    const { data, error: writeError } = await admin
      .from("seasons")
      .update({ season_data: next, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", auth.user.id)
      .eq("updated_at", row.updated_at)
      .select("updated_at,season_data")
      .maybeSingle();
    if (writeError)
      return reply({ error: "Save failed. Refresh the room." }, 500);
    if (!data) return conflict();
    return reply(data);
  } catch (e) {
    if (e instanceof ReviewError) return reply({ error: e.message }, 422);
    const status = e instanceof DynastyApiError ? e.status : 0;
    return reply(
      {
        error:
          status === 429
            ? "Dynasty request limit reached. Wait a minute."
            : [401, 403].includes(status)
              ? "Check the Dynasty key and subscription."
              : "Could not read the Dynasty snapshot. Manual check-in is still available.",
      },
      502,
    );
  }
}
