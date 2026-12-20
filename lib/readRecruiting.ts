import { connectDynasty } from "./readDynasty";
import { ReviewError } from "./dynasty";

export async function recruitingFeeds(id: number, key: string) {
  return recruitingFrom(await connectDynasty(id, key));
}
export async function recruitingFrom({
  api,
  league,
}: Awaited<ReturnType<typeof connectDynasty>>) {
  const period = league.data.current_period;
  if (!period) throw new ReviewError("No recruiting period is available.");
  const feeds = await Promise.allSettled([
    api.listRecruits({ type: "overall" }),
    api.listRecruitingClasses({ type: "overall" }),
    api.listRecruitCommits({ season: period.season, type: "overall" }),
  ]);
  return { league, feeds };
}
