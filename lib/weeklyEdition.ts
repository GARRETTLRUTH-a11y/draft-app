import { weekNumber } from "./dynasty";
import type { Center } from "./recruiting";
import type { News } from "./newsroom";
import { leagueOrigin } from "./leagueShare";

export function fastestClimber(news: Pick<News, "rankings">) {
  return news.rankings
    .filter((t) => (t.change ?? 0) > 0)
    .sort((a, b) => b.change! - a.change!)[0];
}
const clean = (text: string) =>
  text
    .replace(/[^\p{L}\p{N} .’&'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 112);

// Include the same short edition in the commissioner's review and the single
// check-in post. The complete text participates in the week approval hash.
export function weeklyEdition(news: News, center?: Center | null) {
  const lines: string[] = [];
  if (!news.fresh) return "";
  if (
    !news.mismatches &&
    !news.issues.involvedGenesis &&
    news.rankings.length
  ) {
    lines.push(
      "**Power rankings** · " +
        news.rankings
          .slice(0, 3)
          .map((t) => "#" + t.rank + " " + clean(t.name))
          .join("  /  "),
    );
    const mover = fastestClimber(news);
    if (mover)
      lines.push(
        "Biggest climb · " +
          clean(mover.name) +
          " ↑" +
          mover.change +
          " to #" +
          mover.rank,
      );
  } else if (news.mismatches || news.issues.involvedGenesis) {
    lines.push(
      "**Power rankings** · Provisional while records are being verified.",
    );
  }
  const h = news.highlight;
  if (h && !h.score)
    lines.push(
      "**Game of the week** · " +
        clean(h.away) +
        (h.neutral ? " vs. " : " at ") +
        clean(h.home),
    );
  if (
    center?.fresh &&
    center.season === news.season &&
    center.version === news.version &&
    weekNumber(center.week, news.season) === news.week
  ) {
    const moves = center.news
      .filter((e) => {
        const n = weekNumber(e.period, news.season);
        return n === news.week || n === news.week - 1;
      })
      .sort(
        (a, b) =>
          weekNumber(b.period, news.season)! -
            weekNumber(a.period, news.season)! || b.stars - a.stars,
      );
    const top = moves[0];
    if (top)
      lines.push(
        "**Recruiting · " +
          clean(top.period) +
          "** · " +
          (top.stars ? top.stars + "★ " : "") +
          clean(top.headline),
      );
    const best = center.ranks.find(
      (c) => c.genesis && c.rank > 0 && c.commits > 0,
    );
    if (best && weekNumber(center.classWeek, news.season) === news.week)
      lines.push(
        "Top Genesis class · " +
          clean(best.name) +
          " · #" +
          best.rank +
          " nationally",
      );
    else if (
      !top &&
      center.battles &&
      weekNumber(center.boardWeek, news.season) === news.week
    )
      lines.push(
        "**Recruiting** · " +
          center.battles +
          " shared targets across Genesis schools",
      );
  }
  lines.push(
    "[Weekly news](<" +
      leagueOrigin +
      "/newsroom>) · [Recruiting](<" +
      leagueOrigin +
      "/recruiting#updates>) · [Stat leaders](<" +
      leagueOrigin +
      "/stats>)",
  );
  return lines.join("\n");
}
