import { connectDynasty } from "./readDynasty";
import type { RecruitingClassesResponse } from "cfb27-dynasty";
type Source = Awaited<ReturnType<typeof connectDynasty>>;
import { ReviewError, weekNumber } from "./dynasty";

export async function recruitingFeeds(id: number, key: string) {
  return recruitingFrom(await connectDynasty(id, key));
}
export async function recruitingFrom(
  { api, league, calendar }: Source,
  archiveWeek?: number,
) {
  const period = league.data.current_period;
  if (!period) throw new ReviewError("No recruiting period is available.");
  const [cal, feeds] = await Promise.all([
    calendar(false),
    Promise.allSettled([
      api.listRecruits({ type: "overall" }),
      api.listRecruitingClasses({ type: "overall" }),
      api.listRecruitCommits({ season: period.season, type: "overall" }),
    ]),
  ]);
  for (const response of [feeds[0], feeds[1]]) {
    if (response.status === "fulfilled" && response.value.period)
      response.value = {
        ...response.value,
        period: cal.period(response.value.period),
      };
  }
  const commits = feeds[2];
  if (commits.status === "fulfilled" && commits.value.season === period.season)
    commits.value = {
      ...commits.value,
      data: commits.value.data.map((e) => ({
        ...e,
        season_text: cal.label(e.season_text),
      })),
    };
  const history =
    feeds[1].status === "fulfilled"
      ? await earlierClasses(api, cal, feeds[1].value, archiveWeek).catch(
          () => [],
        )
      : [];
  return { league: cal.league, feeds, history };
}

// Match period labels through the same calendar as the board. Never infer
// previous weeks by subtracting from a database ID or counting syncs.
async function earlierClasses(
  api: Source["api"],
  cal: Awaited<ReturnType<Source["calendar"]>>,
  current: RecruitingClassesResponse,
  archiveWeek?: number,
) {
  const year = current.period.season;
  const week = weekNumber(current.period.season_text, year);
  if (week === null || week < 1) return [];
  const periods = await api.listPeriods();
  if (
    periods.league_id !== current.league_id ||
    periods.data_version !== current.data_version
  )
    return [];
  const wanted = new Set([week - 1, week - 2]);
  if (archiveWeek != null && archiveWeek < week) {
    wanted.add(archiveWeek);
    wanted.add(archiveWeek - 1);
  }
  const reads = [...wanted]
    .filter((n) => n >= 0)
    .map(async (n) => {
      const matches = periods.data
        .map(cal.period)
        .filter(
          (p) => p.season === year && weekNumber(p.season_text, year) === n,
        );
      if (matches.length !== 1) return null;
      const period = matches[0];
      const past = await api.listRecruitingClasses({
        type: "overall",
        period: String(period.id),
      });
      if (
        past.period?.id !== period.id ||
        past.period.season !== year ||
        weekNumber(cal.label(past.period.season_text), year) !== n
      )
        return null;
      return { ...past, period };
    });
  const settled = await Promise.allSettled(reads);
  return settled.flatMap((r) =>
    r.status === "fulfilled" && r.value ? [r.value] : [],
  );
}
