import type { SeasonData } from "./season";
import type { readSnapshot } from "./readDynasty";
import { buildWeeklyPreview } from "./weeklyPreview";

// Only the aligned, public part of a verified slate can augment a member view.
// Keep RTA as the fallback during a week change or a provider outage.
export function memberWeek(
  room: SeasonData,
  snapshot: Awaited<ReturnType<typeof readSnapshot>>,
  league: number,
  now = Date.now(),
) {
  const { review, details } = buildWeeklyPreview(room, snapshot, league, now);
  const { year, stage, syncedAt } = review.week;
  if (
    details.ahead ||
    !details.verified ||
    now - Date.parse(syncedAt) > 3600000
  )
    return null;
  return {
    year,
    stage,
    syncedAt,
    ready: review.rows.filter((row) => row.roomReady || row.eligible).length,
    games: details.games.map(({ away, home, final }) => ({
      away,
      home,
      final,
    })),
  };
}
export type MemberWeek = NonNullable<ReturnType<typeof memberWeek>>;
