import { classLines } from "./classMovement";
import type { WeeklyAwards } from "./weeklyAwards";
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
export function weeklyEdition(
  news: News,
  center?: Center | null,
  awards?: WeeklyAwards | null,
  limit = 1680,
  openerOnly = false,
  classesAttached = false,
) {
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
  if (
    awards?.fresh &&
    awards.season === news.season &&
    awards.current === news.week &&
    awards.week === news.week - 1 &&
    awards.version === news.version
  ) {
    const names: string[] = [];
    for (const [label, d] of [
      ["PvP", awards.pvp],
      ["vs CPU", awards.cpu],
    ] as const) {
      if (d.review || d.games !== d.covered || d.waiting) continue;
      for (const [unit, players] of [
        ["O", d.offense],
        ["D", d.defense],
      ] as const) {
        if (!players.length) continue;
        const list = players
          .map((p) => clean(p.name) + " (" + clean(p.school) + ")")
          .join(" & ");
        names.push(
          label +
            " " +
            unit +
            " · " +
            (list.length > 105 ? players.length + " shared winners" : list),
        );
      }
    }
    if (names.length)
      lines.push(
        "**Week " +
          awards.week +
          " · Players of the week**\n" +
          names.join("\n"),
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
        return n === news.week || (!openerOnly && n === news.week - 1);
      })
      .sort(
        (a, b) =>
          weekNumber(b.period, news.season)! -
            weekNumber(a.period, news.season)! || b.stars - a.stars,
      );
    const top = moves[0];
    if (top) {
      const group = moves.filter((m) => m.period === top.period);
      const headlines = group
        .slice(0, 4)
        .map(
          (e) =>
            (e.stars ? e.stars + "★ " : "") +
            (e.position ? clean(e.position) + " " : "") +
            clean(e.headline),
        );
      if (group.length > headlines.length)
        headlines.push(
          "+" + (group.length - headlines.length) + " more in Recruiting",
        );
      lines.push(
        "**Recruiting · " + clean(top.period) + "**\n" + headlines.join("\n"),
      );
    }
    const battle = center.rows
      ?.filter((p) => p.battle && p.stars >= 4 && p.rank > 0)
      .sort((a, b) => a.rank - b.rank)[0];
    if (battle && weekNumber(center.boardWeek, news.season) === news.week)
      lines.push(
        "**Recruiting battle** · " +
          battle.stars +
          "★ " +
          clean(battle.pos) +
          " " +
          clean(battle.name) +
          " · " +
          battle.targets.slice(0, 4).map(clean).join(" vs "),
      );
    const best = center.ranks.find(
      (c) => c.genesis && c.rank > 0 && c.commits > 0,
    );
    const table = center.tables?.find((t) => t.week === news.week);
    if (table && !classesAttached)
      lines.push(
        "**Week " +
          table.week +
          " · Top " +
          table.rows.length +
          " user classes · National rank (weekly change)**\n" +
          classLines(table).join("\n"),
      );
    else if (
      !classesAttached &&
      best &&
      weekNumber(center.classWeek, news.season) === news.week
    )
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
  const links =
    "[Genesis SportsCenter](<" +
    leagueOrigin +
    "/sportscenter>) · [Game day](<" +
    leagueOrigin +
    "/gameday>) · [Awards](<" +
    leagueOrigin +
    "/awards>) · [Recruiting](<" +
    leagueOrigin +
    "/recruiting#updates>) · [Stat leaders](<" +
    leagueOrigin +
    "/stats>) · [Rankings](<" +
    leagueOrigin +
    "/newsroom>)";
  // Keep the check-in controls and links intact if a recap nears Discord's message limit.
  const summary: string[] = [];
  let left = limit - links.length;
  for (const line of lines.flatMap((item) =>
    item.includes("user classes · National rank") ? [item] : item.split("\n"),
  )) {
    if (line.length + 1 > left) break;
    summary.push(line);
    left -= line.length + 1;
  }
  if (summary.at(-1)?.endsWith("**")) summary.pop();
  return [...summary, links].join("\n");
}
