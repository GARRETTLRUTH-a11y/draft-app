import { applyReview, teamKey } from "./dynasty";
import { buildGenesisLine } from "./genesisLines";
import { formatWeekLabel, type SeasonData } from "./season";
import { buildWeeklyPreview } from "./weeklyPreview";
import type { readSnapshot } from "./readDynasty";

// The schedule is available before the active period changes. A projection
// has no revision, delivery jobs, or room changes and cannot be approved.
export function waitingForAdvance(
  room: SeasonData,
  snap: Awaited<ReturnType<typeof readSnapshot>>,
  league: number,
  now = Date.now(),
) {
  const { review, details, lookahead } = buildWeeklyPreview(
    room,
    snap,
    league,
    now,
    true,
  );
  if (details.ahead !== 0) return null;
  const rated = applyReview(room, review, {
    ready: [],
    ratings: true,
    schedule: false,
  });
  const games = lookahead?.games ?? [];
  const teams = games.flatMap((g) => [teamKey(g.away), teamKey(g.home)]);
  const issues =
    (lookahead?.issues.length ?? 0) + teams.length - new Set(teams).size;
  return {
    waiting: true as const,
    from: review.week.label,
    next: lookahead ? formatWeekLabel(room.currentWeek + 1) : null,
    syncedAt: review.week.syncedAt,
    checkedAt: new Date(now).toISOString(),
    missing: details.games
      .filter((g) => !g.final)
      .map((g) => g.away + " at " + g.home),
    issues,
    matchups: games
      .filter((g) => g.kind === "PvP" && !g.final)
      .map(({ away, home }) => {
        let line: string | null = null;
        if (!issues && details.verified) {
          try {
            line = buildGenesisLine(
              rated,
              away,
              home,
              false,
              snap,
              room.currentWeek,
            ).displayLine;
          } catch {
            /* Incomplete ratings should not interrupt polling. */
          }
        }
        return { away, home, line };
      }),
    cpu: games
      .filter((g) => g.kind === "CPU")
      .map((g) => g.away + " at " + g.home),
  };
}
export type Waiting = NonNullable<ReturnType<typeof waitingForAdvance>>;
