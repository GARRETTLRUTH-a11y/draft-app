import { leagueOrigin } from "@/lib/leagueShare";
import { genesisRoom } from "./genesisRelease";
import { formatWeekLabel, periodHeading } from "./season";
export type LiveWeekInfo = {
  current: string;
  next: string;
  heading: string;
  url: string;
} | null;
import { launchAction, launchReview } from "./launchReview";
import { discordAudit } from "./coachAccess";
import type { Patch } from "./roomPreview";
import { loadBoard, type Board } from "./roomDraft";
import { readOperations } from "./roomStore";
import { overlay } from "./roomPreview";
import { createClient } from "@supabase/supabase-js";
import { DynastyApiError } from "cfb27-dynasty";
import { ReviewError } from "@/lib/dynasty";
import { isGenesisPreview } from "@/lib/previewScope";
import type { SeasonData } from "@/lib/season";

export function reply(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function withPreviewRoom(
  request: Request,
  scheduled: boolean,
  handle: (context: {
    room: SeasonData;
    live: LiveWeekInfo;
    league: number;
    apiKey: string;
    id: string;
    operations?: Awaited<ReturnType<typeof readOperations>>;
    loadDraft: () => Promise<Board>;
    launchReview: () => ReturnType<typeof launchReview>;
    launchAction: (
      input: Record<string, unknown>,
    ) => ReturnType<typeof launchAction>;
    audit: (p: Patch) => ReturnType<typeof discordAudit>;
  }) => Promise<Response>,
) {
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
  try {
    const admin = createClient(url, secret, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    let roomQuery = admin.from("seasons").select("season_data").eq("id", id);
    let owner = "";
    if (!scheduled) {
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user)
        return reply({ error: "Sign in as commissioner." }, 401);
      owner = data.user.id;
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
        { error: "Only the owner of this Genesis room can open this preview." },
        403,
      );
    const base = row.season_data as SeasonData;
    let room = base;
    let operations;
    const path = new URL(request.url).pathname;
    if (
      process.env.GENESIS_HISTORY_STORE_ID &&
      [
        "/api/genesis/preview",
        "/api/genesis/preview/scheduled",
        "/api/genesis/commissioner",
        "/api/genesis/teams",
        "/api/genesis/sportsbook",
        "/api/genesis/recruiting/scheduled",
      ].includes(path)
    ) {
      const state = await readOperations({ id, league, room: base }).catch(
        () => null,
      );
      if (!state)
        return reply(
          { error: "Preview changes unavailable. Refresh to retry." },
          503,
        );
      operations = state;
      room = overlay(base, state.data);
    }
    const launch = () => {
      if (scheduled || !owner || path !== "/api/genesis/launch")
        throw Error("Owner required");
      return { room: base, owner, id, league, apiKey };
    };
    return await handle({
      launchReview: () => launchReview(admin, launch()),
      launchAction: (input) => launchAction(admin, launch(), input),
      room,
      live:
        !scheduled && id === genesisRoom
          ? {
              current:
                base.periodLabel?.trim() || formatWeekLabel(base.currentWeek),
              next: base.periodLabel?.trim()
                ? ""
                : formatWeekLabel(base.currentWeek + 1),
              heading: periodHeading(
                base.periodLabel,
                base.currentWeek,
                base.seasonYear,
              ),
              url: leagueOrigin + "/season/room/" + genesisRoom,
            }
          : null,
      operations,
      audit: (p) => discordAudit(admin, id, base, p),
      loadDraft: () => loadBoard(admin, owner, base),
      league,
      apiKey,
      id,
    });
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
