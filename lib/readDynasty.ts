import { DynastyClient } from "cfb27-dynasty";
import { reviewDynasty, ReviewError } from "./dynasty";
import { formatWeekLabel, type SeasonData } from "./season";

export async function connectDynasty(expectedLeague: number, apiKey: string) {
  const api = new DynastyClient({
    apiKey,
    maxRetries: 0,
    timeoutMs: 8500,
    etagCache: false,
    fetch: (input, init) =>
      fetch(input, { ...init, redirect: "error", cache: "no-store" }),
  });
  const league = await api.getLeague();
  if (
    league.league_id !== expectedLeague ||
    league.data.league_id !== expectedLeague
  )
    throw new ReviewError("Use the Genesis 27 league key.");
  return { api, league };
}
export async function readSnapshot(
  expectedLeague: number,
  apiKey: string,
  includeCpuGames = false,
) {
  return snapshotFrom(
    await connectDynasty(expectedLeague, apiKey),
    includeCpuGames,
  );
}
export async function snapshotFrom(
  { api, league }: Awaited<ReturnType<typeof connectDynasty>>,
  includeCpuGames = false,
) {
  const [members, schedule, standings] = await Promise.all([
    api.listMembers({ period: "current" }),
    api.listSchedule({
      ...(includeCpuGames ? {} : { user_games: true }),
      season: league.data.current_period?.season,
    }),
    api.listStandings({ period: "current" }).catch(() => null),
  ]);
  return { league, members, schedule, standings };
}
export async function readDynasty(
  room: SeasonData,
  expectedLeague: number,
  apiKey: string,
) {
  const { league, members, schedule, standings } = await readSnapshot(
    expectedLeague,
    apiKey,
  );
  return reviewDynasty(
    room,
    formatWeekLabel(room.currentWeek),
    league,
    members,
    schedule,
    standings,
    expectedLeague,
  );
}
