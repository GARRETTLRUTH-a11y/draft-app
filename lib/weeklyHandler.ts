import { createClient } from "@supabase/supabase-js";
import { getCache } from "@vercel/functions";
import { DynastyApiError } from "cfb27-dynasty";
import { ReviewError } from "@/lib/dynasty";
import { readSnapshot } from "@/lib/readDynasty";
import { isGenesisPreview } from "@/lib/previewScope";
import { buildWeeklyPreview } from "@/lib/weeklyPreview";
import { recordCheck, type Background } from "@/lib/weeklyHistory";
import type { SeasonData } from "@/lib/season";

function reply(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function weeklyHandler(request: Request, scheduled: boolean) {
  if (!isGenesisPreview()) return reply({}, 404);
  const token = /^Bearer (\S+)$/i.exec(
    request.headers.get("authorization") || "",
  )?.[1];
  if (!token || (scheduled && token !== process.env.CRON_SECRET))
    return reply({ error: "Sign in as commissioner." }, 401);
  const id = process.env.GENESIS_ROOM_ID?.trim(),
    apiKey = process.env.DYNASTY_API_KEY?.trim();
  const league = Number(process.env.GENESIS_LEAGUE_ID);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secret || !id || !Number.isSafeInteger(league) || league <= 0)
    return reply({ error: "Preview configuration incomplete." }, 503);
  const cacheKey = "genesis-preview-v2-" + league + "-" + id;
  try {
    const admin = createClient(url, secret, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    let roomQuery = admin.from("seasons").select("season_data").eq("id", id);
    if (!scheduled) {
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user)
        return reply({ error: "Sign in as commissioner." }, 401);
      roomQuery = roomQuery.eq("user_id", data.user.id);
    }
    if (!apiKey)
      return reply(
        { error: "Waiting for DYNASTY_API_KEY on the preview branch." },
        503,
      );
    const { data: row, error } = await roomQuery.maybeSingle();
    if (error) return reply({ error: "Unable to read the room." }, 502);
    if (!row?.season_data)
      return reply(
        { error: "Only the owner of this Genesis room can review the week." },
        403,
      );
    const checkedAt = new Date().toISOString();
    const snapshot = await readSnapshot(league, apiKey);
    const view = buildWeeklyPreview(
      row.season_data as SeasonData,
      snapshot,
      league,
    );
    let background: Background | null = null;
    try {
      const saved = (await getCache().get(cacheKey)) as Background | null;
      if (saved?.latest?.checkedAt) background = saved;
    } catch {
      /* Cache is optional for foreground checks. */
    }
    if (scheduled) {
      // Keep aggregate changes for the active preview across deployments. Never cache coach data or messages.
      await getCache().set(cacheKey, recordCheck(view, checkedAt, background), {
        ttl: 86400 * 4,
      });
      console.log("Genesis scheduled review completed");
      return reply({ ok: true });
    }
    return reply({ ...view, checkedAt, background });
  } catch (e) {
    if (scheduled)
      return reply({ ok: false }, e instanceof ReviewError ? 422 : 502);
    if (e instanceof ReviewError) return reply({ error: e.message }, 422);
    const status = e instanceof DynastyApiError ? e.status : 0;
    return reply(
      {
        error:
          status === 429
            ? "Dynasty rate limit reached. Try again later."
            : [401, 403].includes(status)
              ? "Dynasty rejected access. Check the league key and subscription."
              : "Unable to read the current week. Retry when the services are available.",
      },
      502,
    );
  }
}
