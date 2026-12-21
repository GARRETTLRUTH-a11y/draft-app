import { seasonCalendar } from "./dynastyCalendar";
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
  // Reuse the same version for commissioner, schedule and recruiting reads
  // within a single request. A new refresh always gets a new connection.
  const load = async (full: boolean) => {
    const [members, schedule] = await Promise.all([
      api.listMembers({ period: "current" }),
      api.listSchedule({
        ...(full ? {} : { user_games: true }),
        season: league.data.current_period?.season,
      }),
    ]);
    return { ...seasonCalendar(league, members, schedule), schedule };
  };
  let full: ReturnType<typeof load> | undefined,
    games: ReturnType<typeof load> | undefined;
  const calendar = (all: boolean) =>
    all ? (full ??= load(true)) : (full ?? (games ??= load(false)));
  return { api, league, calendar };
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
  { api, calendar }: Awaited<ReturnType<typeof connectDynasty>>,
  includeCpuGames = false,
) {
  const [c, standings] = await Promise.all([
    calendar(includeCpuGames),
    api.listStandings({ period: "current" }).catch(() => null),
  ]);
  return {
    league: c.league,
    members: c.members,
    schedule: c.schedule,
    standings: standings
      ? { ...standings, period: c.period(standings.period) }
      : null,
  };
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
