import { winner, loser, scoreLine, type News } from "./newsroom";
import { plain } from "./sportsCenterStories";
import type { WeeklyAwards } from "./weeklyAwards";
type Game = News["games"][number];

export function gameReport(
  news: News,
  g: Game,
  awards: WeeklyAwards | null,
  capsule?: string,
) {
  const w = winner(g),
    l = loser(g),
    gap = w.score - l.score;
  const result =
    capsule ||
    (g.upset
      ? plain(w.name) +
        " took down No. " +
        l.poll +
        " " +
        plain(l.name) +
        " by " +
        gap +
        "."
      : !l.score
        ? plain(w.name) +
          " held " +
          plain(l.name) +
          " scoreless in a " +
          gap +
          "-point win."
        : gap <= 8
          ? plain(l.name) +
            " finished within one possession of " +
            plain(w.name) +
            ". The teams combined for " +
            (w.score + l.score) +
            " points."
          : plain(w.name) +
            " outscored " +
            plain(l.name) +
            " by " +
            gap +
            " in a game that produced " +
            (w.score + l.score) +
            " points.");
  const story: string[] = [];
  const next: string[] = [];
  const stars = awards?.gameStars?.find(
    (s) => s.away === g.away.key && s.home === g.home.key,
  );
  if (!stars?.flow?.length || g.disconnect || g.upset || (g.pvp && capsule))
    story.push(result);
  if (!g.disconnect && stars?.flow?.length)
    story.push(...stars.flow.map(plain));
  const through = (key: number) =>
    news.games
      .filter(
        (x) => x.week <= g.week && (x.home.key === key || x.away.key === key),
      )
      .sort((a, b) => b.week - a.week);
  const sideScore = (x: Game, key: number) =>
    x.home.key === key ? x.home.score : x.away.score;
  const avg = (games: Game[], key: number) =>
    Number(
      (
        games.reduce((sum, x) => sum + sideScore(x, key), 0) / games.length
      ).toFixed(1),
    );
  for (const side of [w, l]) {
    if (
      !side.player &&
      !side.auto &&
      !news.rankings.some((t) => t.name === side.name)
    )
      continue;
    const name = plain(side.name),
      won = side === w;
    const games = through(side.key);
    const before = games.filter((x) => x.week < g.week);
    const wins = games.filter((x) => winner(x).key === side.key).length,
      losses = games.length - wins;
    const streak = games.findIndex((x) => (winner(x).key === side.key) !== won);
    const run = streak < 0 ? games.length : streak;
    const record = wins + "–" + losses;
    const clean =
      !news.issues.involvedGenesis &&
      !news.rankings.find((t) => t.name === side.name)?.mismatch;
    if (clean && run >= 2)
      story.push(
        name +
          " " +
          (won ? "has won " : "has lost ") +
          run +
          " straight and stands at " +
          record +
          ".",
      );
    else if (clean && before.length)
      story.push(
        name +
          (won ? " improved to " : " fell to ") +
          record +
          (before.length >= 2
            ? ", scoring " +
              side.score +
              " after averaging " +
              avg(before, side.key) +
              " in its previous " +
              before.length +
              " games."
            : "."),
      );
    const n = g.week + 1;
    const fixtures = (news.fixtures ?? []).filter(
      (f) => f.week === n && (f.home === side.key || f.away === side.key),
    );
    const opponents = new Map(
      fixtures.map((f) =>
        f.home === side.key ? [f.away, f.awayName] : [f.home, f.homeName],
      ),
    );
    if (opponents.size !== 1) {
      next.push(
        opponents.size
          ? name + " · Schedule under review."
          : name + " has an open date on the schedule.",
      );
      continue;
    }
    const [id, raw] = [...opponents][0],
      opponent = plain(raw);

    const fixture = fixtures[0];
    const points = fixture.away === id ? fixture.awayAvg : fixture.homeAvg;
    const stakes = !clean
      ? ""
      : losses === 0
        ? "A win would keep " + name + " unbeaten at " + (wins + 1) + "–0."
        : wins === 0
          ? "A win would be the first of the season for " + name + "."
          : wins === losses
            ? "The result puts " +
              name +
              " either one game above or one below .500."
            : wins === losses - 1
              ? "A win brings " + name + " back to .500."
              : wins === losses + 1
                ? "A loss drops " + name + " back to .500."
                : "A win would put " +
                  name +
                  " at " +
                  (wins + 1) +
                  "–" +
                  losses +
                  ". A loss would put them at " +
                  wins +
                  "–" +
                  (losses + 1) +
                  ".";
    let matchup = "";
    if (points != null && clean) {
      const allowed = Number(
        (
          games.reduce(
            (total, x) =>
              total + x.home.score + x.away.score - sideScore(x, side.key),
            0,
          ) / games.length
        ).toFixed(1),
      );

      matchup =
        opponent +
        " averages " +
        points +
        " points per game. " +
        name +
        " allows " +
        allowed +
        ".";
    }
    next.push(
      [name + " vs. " + opponent + ".", matchup, stakes]
        .filter(Boolean)
        .join(" "),
    );
  }
  return {
    score: scoreLine(g),
    upset: g.upset,
    pvp: g.pvp,
    story: [
      story.join(" "),
      ...(!g.disconnect ? (stars?.lines ?? []) : []).map(
        (s) =>
          "⭐ " +
          plain(s)
            .replace(/^([A-Z])\.(?=[A-Z])/, "$1. ")
            .replace(/\b1 sacks\b/g, "1 sack")
            .replace(/\b1 fumbles\b/g, "1 fumble"),
      ),
    ].join("\n"),
    next,
  };
}
