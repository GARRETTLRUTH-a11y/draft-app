import { applyReview } from "./dynasty";
import { memberRelease, genesisRoom } from "./genesisRelease";
import { readSnapshot } from "./readDynasty";
import type { SeasonData } from "./season";
import { buildWeeklyPreview } from "./weeklyPreview";

// An automatic refresh can only update team attributes. Keep settled and open
// markets, check-ins, the schedule and the commissioner's week intact.
export function applyRatingSnapshot(
  room: SeasonData,
  snapshot: Awaited<ReturnType<typeof readSnapshot>>,
  league: number,
  now = Date.now(),
) {
  const { details, review } = buildWeeklyPreview(room, snapshot, league, now);
  const age = now - Date.parse(review.week.syncedAt);
  if (
    !details.verified ||
    details.ahead ||
    !details.changed ||
    !Number.isFinite(age) ||
    age < -60000 ||
    age > 3600000
  )
    return room;
  const { players } = applyReview(room, review, {
    ratings: true,
    ready: [],
    schedule: false,
  });
  return { ...room, players };
}

export async function refreshRatings(
  id: string,
  room: SeasonData,
): Promise<{
  room: SeasonData;
  snapshot?: Awaited<ReturnType<typeof readSnapshot>>;
}> {
  if (id !== genesisRoom || !memberRelease()) return { room };
  try {
    const league = Number(process.env.GENESIS_LEAGUE_ID);
    const snapshot = await readSnapshot(
      league,
      process.env.DYNASTY_API_KEY!.trim(),
      true,
    );
    return { room: applyRatingSnapshot(room, snapshot, league), snapshot };
  } catch {
    console.warn("Genesis ratings unavailable. Keeping last saved values.");
    return { room };
  }
}
