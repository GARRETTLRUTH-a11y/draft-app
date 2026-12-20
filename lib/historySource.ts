import type { connectDynasty } from "./readDynasty";
import type { ScheduleResponse, StandingsResponse } from "cfb27-dynasty";
import { ReviewError } from "./dynasty";

type Source = Awaited<ReturnType<typeof connectDynasty>>;
export const inaugural = 2026;
export async function historySource(
  source: Source,
  current: ScheduleResponse,
  standings: StandingsResponse | null,
) {
  const { api, league } = source;
  const year = league.data.current_period?.season;
  function scoped<T extends { league_id: number; data_version: number }>(r: T) {
    if (
      r.league_id !== league.league_id ||
      r.data_version !== league.data_version
    )
      throw new ReviewError(
        "Dynasty changed during the history check. Refresh to retry.",
      );
    return r;
  }
  if (
    !year ||
    scoped(current).season !== year ||
    !standings ||
    scoped(standings).period.id !== league.data.current_period?.id
  )
    throw new ReviewError("Current standings are unavailable.");
  const [history, periods] = await Promise.all([
    api
      .listLeagueHistory({ since: inaugural })
      .then(scoped)
      .catch(() => null),
    api
      .listPeriods()
      .then(scoped)
      .catch(() => null),
  ]);
  const years = Array.from(new Set(league.data.seasons))
    .filter((y) => Number.isInteger(y) && y >= inaugural && y < year)
    .sort((a, b) => b - a);
  const seasons: {
    year: number;
    schedule: ScheduleResponse;
    standings: StandingsResponse | null;
  }[] = [{ year, schedule: current, standings }];
  const missing: number[] = [];
  for (const season of years) {
    const period = periods?.data.find((p) => p.season === season);
    const [games, table] = await Promise.all([
      api
        .listSchedule({ season, user_games: true })
        .then(scoped)
        .catch(() => null),
      period
        ? api
            .listStandings({ period: String(period.id) })
            .then(scoped)
            .catch(() => null)
        : null,
    ]);
    if (!games || games.season !== season) {
      missing.push(season);
      continue;
    }
    seasons.push({
      year: season,
      schedule: games,
      standings:
        table?.period.season === season && table.period.id === period?.id
          ? table
          : null,
    });
  }
  return {
    seasons,
    missing,
    honors: history?.data ?? null,
    periods: periods?.data ?? [],
  };
}
export type HistorySource = Awaited<ReturnType<typeof historySource>>;
