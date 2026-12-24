import { weeklyTiers } from "./weeklyTiers";
import { recruitingReport } from "./weeklyRecruiting";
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

// The reviewed edition is included in the week approval hash.
export function weeklyEdition(
  news: News,
  center?: Center | null,
  awards?: WeeklyAwards | null,
  openerOnly = false,
  recapAttached = false,
) {
  const lines: string[] = [];
  if (!news.fresh) return "";
  const tiers = openerOnly ? weeklyTiers(news) : [];
  if (tiers.length) {
    lines.push(
      "**Genesis Power Rankings · Week " +
        news.week +
        "**\nModel through Week " +
        (news.week - 1) +
        ". Movement compares the previous model order. National ranks reflect the current poll.",
    );
    for (const t of tiers) {
      const [title, ...sub] = t.name.split("\n");
      lines.push(
        "**" +
          title +
          "**\n" +
          (sub.length ? sub.join(" ") + "\n" : "") +
          t.body,
      );
    }
  } else if (
    !news.mismatches &&
    !news.issues.involvedGenesis &&
    news.rankings.length
  ) {
    lines.push(
      "**Power rankings** · " +
        news.rankings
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
        names.push(label + " " + unit + " · " + list);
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
          battle.targets.map(clean).join(" vs "),
      );
  }
  if (!recapAttached) {
    for (const section of recruitingReport(
      news,
      center,
      openerOnly && news.week > 0 ? news.week - 1 : news.week,
    ).sections)
      lines.push("**" + section.name + "**\n" + section.lines.join("\n"));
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
  return [...lines, links].join("\n");
}
