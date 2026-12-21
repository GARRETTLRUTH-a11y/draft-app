import { connectDynasty } from "./readDynasty";
import { ReviewError } from "./dynasty";

export async function recruitingFeeds(id: number, key: string) {
  return recruitingFrom(await connectDynasty(id, key));
}
export async function recruitingFrom({
  api,
  league,
  calendar,
}: Awaited<ReturnType<typeof connectDynasty>>) {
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
  return { league: cal.league, feeds };
}
