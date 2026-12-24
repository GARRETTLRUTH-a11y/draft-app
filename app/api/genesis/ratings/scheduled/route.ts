import {retryGallery} from "@/lib/gallerySync";
import { after } from "next/server";
import { retryWarWeek } from "@/lib/warWeekly";
import { sweepOperations } from "@/lib/opsDelivery";
import { sweepReady } from "@/lib/readyNotice";
import { createClient } from "@supabase/supabase-js";
import { memberRelease, genesisRoom } from "@/lib/genesisRelease";
import { applyRatingSnapshot } from "@/lib/refreshRatings";
import { readSnapshot } from "@/lib/readDynasty";
import { saveSeason } from "@/lib/saveSeason";
import type { SeasonData } from "@/lib/season";

export async function GET(request: Request) {
  if (
    !memberRelease() ||
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 404 });
  after(retryGallery);
  try {
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );
    const league = Number(process.env.GENESIS_LEAGUE_ID);
    const snap = await readSnapshot(
      league,
      process.env.DYNASTY_API_KEY!.trim(),
      true,
    ).catch(() => undefined);
    const { data: row, error } = await db
      .from("seasons")
      .select("season_data,updated_at,user_id")
      .eq("id", genesisRoom)
      .single();
    if (error || !row?.updated_at) throw Error();
    const room = row.season_data as SeasonData;
    // Saved website and commissioner RTAs can be retried even during
    // a provider outage. Only verified snapshots supply game check-ins.
    let next = room;
    try {
      if (!snap) throw Error();
      next = applyRatingSnapshot(room, snap, league);
    } catch {
      await sweepReady(db, room, undefined, league);
      throw Error();
    }
    if (next !== room) {
      const result = await saveSeason(
        db,
        genesisRoom,
        next,
        undefined,
        row.updated_at,
      );
      if (result.error) throw Error();
    }
    after(retryWarWeek);
    const notices = await sweepReady(db, next, snap, league);
    if (notices === "pending") console.warn("Genesis RTA notice retry pending");
    await sweepOperations(db, next, snap, league, row.user_id).catch(() =>
      console.warn("Genesis operations tracking pending"),
    );
    const changed = next.players.filter(
      (player, i) =>
        player.overallRating !== room.players[i].overallRating ||
        player.offenseRating !== room.players[i].offenseRating ||
        player.defenseRating !== room.players[i].defenseRating,
    ).length;
    console.info("Genesis ratings saved", changed, "of", room.players.length);
    return Response.json(
      { changed, notices },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    console.warn(
      "Genesis ratings refresh deferred. Will retry on the next scheduled run.",
    );
    return new Response(null, { status: 503 });
  }
}
