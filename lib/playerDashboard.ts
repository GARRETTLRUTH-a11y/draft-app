import { fastestClimber } from "./weeklyEdition";
import { teamKey } from "./dynasty";
import type { NewsFeed } from "./newsroom";
import type { SeasonData, SeasonPlayer } from "./season";
import { teamColor, teamConferenceWithOverrides } from "./cfbTeams";

export function currentNews(feed: NewsFeed | null, room: SeasonData) {
  return feed?.fresh &&
    feed.season === room.seasonYear &&
    feed.week === room.currentWeek - 1
    ? feed
    : null;
}
function ranked(news: NewsFeed | null) {
  return !!news && !news.mismatches && !news.issues.involvedGenesis;
}
export function teamProfile(
  room: SeasonData,
  player: SeasonPlayer | undefined,
  news: NewsFeed | null,
) {
  const school = player?.team;
  if (!school) return null;
  const same = (r: { name: string }) => teamKey(r.name) === teamKey(school);
  const row = news?.rankings.find(same);
  const recruits = news?.recruiting;
  const place = recruits?.schools?.find(same);
  const rating = (value?: number | null) =>
    value && value > 0 && value <= 99 ? value : null;
  return {
    school,
    coach: player.name,
    color: teamColor(school) ?? teamColor(row?.name) ?? "#685322",
    conference:
      teamConferenceWithOverrides(school, room.teamConferenceOverrides) ??
      row?.conference,
    record: row ? row.standing.wins + "–" + row.standing.losses : null,
    pvp: row && ranked(news) ? row.pvpWins + "–" + row.pvpLosses : null,
    rank: ranked(news) ? row?.rank : null,
    rating: rating(row?.overall) ?? rating(player.overallRating),
    classRank: place && place.rank > 0 ? place.rank : null,
    commits: place?.commits,
    query: "?school=" + encodeURIComponent(school),
  };
}
export function teamFinal(final: string | null | undefined, away: boolean) {
  const score = final?.match(/^(\d+)\s*[–-]\s*(\d+)$/);
  if (!score) return null;
  const [ours, theirs] = away ? [score[1], score[2]] : [score[2], score[1]];
  return {
    result:
      Number(ours) > Number(theirs)
        ? "Win"
        : Number(ours) < Number(theirs)
          ? "Loss"
          : "Tie",
    score: ours + "–" + theirs,
  };
}
export type Feature = {
  label: string;
  title: string;
  detail: string;
  href: string;
  action: string;
  teams: string[];
};
export function features(news: NewsFeed | null): Feature[] {
  const slides: Feature[] = [];
  const h = news?.highlight;
  if (h && !h.score)
    slides.push({
      label: "Game of the week",
      title: h.away + (h.neutral ? " vs. " : " at ") + h.home,
      detail: h.angle || "Compare the two teams before kickoff.",
      href: "/gameday?school=" + encodeURIComponent(h.away),
      action: "Game preview",
      teams: [h.away, h.home],
    });
  const upset = news?.upsets
    .filter((g) => g.week >= news.week - 1 && g.week <= news.week)
    .sort((a, b) => b.week - a.week || Number(b.pvp) - Number(a.pvp))[0];
  if (upset) {
    const [win, loss] =
      upset.away.score > upset.home.score
        ? [upset.away, upset.home]
        : [upset.home, upset.away];
    slides.push({
      label: "Week " + upset.week + " · Upset",
      title: win.name + " shocks " + loss.name,
      detail:
        "Final · " +
        win.name +
        " " +
        win.score +
        "–" +
        loss.score +
        " " +
        loss.name,
      href: "/newsroom#results",
      action: "All results",
      teams: [win.name, loss.name],
    });
  }
  const board = news?.recruiting;
  const update = board?.recent[0] ?? board?.battles[0] ?? board?.commits[0];
  if (update)
    slides.push({
      label: "Recruiting · " + update.label,
      title: update.headline,
      detail: update.detail,
      href: board?.recent.length ? "/recruiting#updates" : "/recruiting",
      action: "Recruiting center",
      teams: [],
    });
  if (news && ranked(news) && news.rankings.length) {
    const first = news.rankings[0];
    const mover = fastestClimber(news);
    slides.push({
      label: "Power rankings",
      title: first.name + " leads Genesis",
      detail: mover
        ? mover.name + " climbs " + mover.change + " to #" + mover.rank + "."
        : news.rankings
            .slice(0, 3)
            .map((t) => "#" + t.rank + " " + t.name)
            .join("  ·  "),
      href: "/newsroom",
      action: "Full rankings",
      teams: [first.name],
    });
  }
  if (!slides.length)
    slides.push({
      label: "Genesis SportsCenter",
      title: "Around the league",
      detail: "Catch up on weekly recaps, results and rivalries.",
      href: "/sportscenter",
      action: "Open SportsCenter",
      teams: [],
    });
  slides.push({
    label: "Weekly awards",
    title: "Players of the week",
    detail: "See who led each side of the ball in PvP and CPU games.",
    href: "/awards",
    action: "View winners",
    teams: [],
  });
  return slides;
}
