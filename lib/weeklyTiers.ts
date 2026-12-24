import type { News } from "./newsroom";
import { plain } from "./sportsCenterStories";

const titles = [
  "👑 Tier 1 · The Front-Runners",
  "🔥 Tier 2 · In the Hunt",
  "⚔️ Tier 3 · The Proving Ground",
  "🚨 Tier 4 · Genesis Chaos",
];
type Team = NonNullable<News["opening"]>[number];
function takeaway(team: Team, next: Team | undefined | null, week: number) {
  const games = team.schedule,
    name = plain(team.name);
  if (!games.length) return "Still waiting on a first final.";
  const last = games[0],
    previous = games[1],
    gap = Math.abs(last.us - last.them);
  const ranked = games.filter((g) => g.won && g.poll);
  const forTotal = games.reduce((s, g) => s + g.us, 0),
    against = games.reduce((s, g) => s + g.them, 0);
  const tight = games.filter((g) => Math.abs(g.us - g.them) <= 8);
  const hits = games.filter((g) => g.us >= 50);
  if (next && !team.auto && !next.auto && next.schedule.length) {
    const rival = plain(next.name);
    const allowed = next.schedule.reduce((s, g) => s + g.them, 0);
    const avg = Number((allowed / next.schedule.length).toFixed(1));
    const otherPPG = Number(
      (
        next.schedule.reduce((s, g) => s + g.us, 0) / next.schedule.length
      ).toFixed(1),
    );
    if (!next.losses && team.losses)
      return (
        name +
        " can hand " +
        rival +
        " its first loss. The catch? " +
        rival +
        " is averaging " +
        otherPPG +
        " points a game."
      );
    if (!team.losses && team.wins && next.losses && last.week !== week)
      return (
        "An idle week kept " +
        name +
        " at " +
        team.wins +
        "–0. " +
        rival +
        " has allowed " +
        avg +
        " a game. Can it keep " +
        name +
        " below its " +
        Number((forTotal / games.length).toFixed(1)) +
        " average?"
      );
    if (against <= games.length * 14 && otherPPG > 35)
      return (
        name +
        " has given up " +
        against +
        " points all year. " +
        rival +
        " averages " +
        otherPPG +
        " in a single game."
      );
    if (last.us > avg + 20)
      return (
        name +
        " just put up " +
        last.us +
        ". " +
        rival +
        " allows " +
        avg +
        " a game. Something has to give."
      );
  }
  if (
    tight.length > 0 &&
    !team.wins &&
    team.losses >= 2 &&
    last.us > 0 &&
    previous &&
    previous.us === 0
  )
    return (
      "From a shutout loss to " +
      last.us +
      " points against " +
      plain(last.opponent) +
      ". Still no win. " +
      name +
      " has lost " +
      tight.length +
      " by one score or less."
    );
  if (previous && last.won && previous.won && !previous.them)
    return (
      "Two wins, one shutout and a combined " +
      (last.us + previous.us) +
      "–" +
      last.them +
      " score over the last two games."
    );
  if (
    last.pvp &&
    last.won &&
    previous &&
    !previous.pvp &&
    last.them < previous.them
  )
    return (
      name +
      " held " +
      plain(last.opponent) +
      " to " +
      last.them +
      " after giving up " +
      previous.them +
      " against " +
      plain(previous.opponent) +
      "."
    );
  if (last.pvp && !last.won && gap <= 8 && previous && previous.won)
    return (
      "A " +
      (previous.us - previous.them) +
      "-point win over " +
      plain(previous.opponent) +
      " last time out. Now a " +
      gap +
      "-point loss to " +
      plain(last.opponent) +
      ". " +
      name +
      " is " +
      team.pvpWins +
      "–" +
      team.pvpLosses +
      " in PvP."
    );
  if (last.pvp && last.won && gap <= 3)
    return (
      name +
      " has won " +
      tight.filter((g) => g.won).length +
      " of " +
      tight.length +
      " one-score games. " +
      (gap === 3
        ? "A field goal was the entire margin this time."
        : "The margin this time was " + gap + ".")
    );
  if (
    !last.pvp &&
    last.won &&
    gap <= 8 &&
    previous &&
    !previous.won &&
    previous.them - previous.us < 14
  )
    return (
      "Back on the right side of a close one. " +
      name +
      " followed a loss to " +
      plain(previous.opponent) +
      " with a " +
      gap +
      "-point win over " +
      plain(last.opponent) +
      "."
    );
  if (!last.won && !last.us)
    return (
      "Zero points. " +
      (previous
        ? name +
          " put up " +
          previous.us +
          " against " +
          plain(previous.opponent) +
          " the game before. "
        : "") +
      "The offense needs a reset."
    );
  if (last.won && !team.losses && ranked.length >= 2)
    return (
      ranked.length +
      " ranked wins already. " +
      name +
      " has outscored those opponents " +
      ranked.reduce((s, g) => s + g.us, 0) +
      "–" +
      ranked.reduce((s, g) => s + g.them, 0) +
      "."
    );
  if (last.won && last.poll && !last.ourPoll)
    return (
      "Unranked at kickoff. Still took down No. " +
      last.poll +
      " " +
      plain(last.opponent) +
      " by " +
      gap +
      "."
    );
  if (
    last.won &&
    previous &&
    !previous.won &&
    previous.them - previous.us >= 14
  )
    return (
      "From a " +
      (previous.them - previous.us) +
      "-point loss to " +
      plain(previous.opponent) +
      " to a " +
      gap +
      "-point win. That’s a response."
    );
  if (!last.won && !team.wins && team.losses > 1)
    return (
      "Still searching for win No. 1. Opponents have outscored " +
      name +
      " " +
      against +
      "–" +
      forTotal +
      "."
    );
  if (team.wins === 1 && last.won && games.length > 1)
    return (
      "Off the mat. " +
      name +
      " snapped a " +
      team.losses +
      "-game skid and finally got in the win column."
    );
  if (tight.length >= 2 && gap <= 8) {
    const wins = tight.filter((g) => g.won).length;
    return (
      "Another one down to a single score. " +
      name +
      " is " +
      wins +
      "–" +
      (tight.length - wins) +
      " in those games."
    );
  }
  if (games.length > 1 && against <= games.length * 14)
    return (
      "Good luck finding the end zone. " +
      name +
      " has allowed " +
      against +
      " points in " +
      games.length +
      " games."
    );
  if (hits.length > 1 && last.us >= 50)
    return (
      "The scoreboard is getting a workout. That’s " +
      hits.length +
      " games with 50 or more for " +
      name +
      "."
    );
  if (last.pvp)
    return (
      "That puts " +
      name +
      " at " +
      team.pvpWins +
      "–" +
      team.pvpLosses +
      " against Genesis coaches. Those games carry double weight in the model."
    );
  if (previous && Math.abs(last.us - previous.us) >= 14)
    return (
      name +
      " scored " +
      Math.abs(last.us - previous.us) +
      (last.us > previous.us ? " more" : " fewer") +
      " points than it did against " +
      plain(previous.opponent) +
      "."
    );
  if (previous && previous.won === last.won)
    return (
      "Over the last two games, " +
      name +
      " has " +
      (last.won ? "outscored opponents " : "been outscored ") +
      (last.won ? last.us + previous.us : last.them + previous.them) +
      "–" +
      (last.won ? last.them + previous.them : last.us + previous.us) +
      "."
    );
  return (
    name +
    " has scored " +
    forTotal +
    " and allowed " +
    against +
    " across " +
    games.length +
    (games.length === 1 ? " game." : " games.")
  );
}
export function weeklyTiers(news: News) {
  const teams = news.opening;
  if (!teams?.length || !news.fresh || news.issues.involvedGenesis) return [];
  const sections: { name: string; body: string }[] = [];
  const opening = new Map(teams.map((t) => [t.name, t]));
  for (const t of teams) {
    const tier = t.rank <= 6 ? 0 : t.rank <= 12 ? 1 : t.rank <= 16 ? 2 : 3;
    const cut = [1, 7, 13, 17].includes(t.rank);
    const previous =
      t.last == null
        ? ""
        : t.last === t.rank
          ? " · ➖"
          : (t.last > t.rank ? " · ⬆️ " : " · ⬇️ ") +
            Math.abs(t.last - t.rank) +
            " from #" +
            t.last;
    const name =
      (cut ? titles[tier] + "\n" : "") +
      "#" +
      t.rank +
      " " +
      plain(t.name) +
      " (" +
      t.wins +
      "–" +
      t.losses +
      ")" +
      previous;
    const g = t.schedule.find((s) => s.week === news.week - 1);
    const result = g
      ? (g.won ? "W " : "L ") +
        (g.home ? "vs. " : "at ") +
        (g.poll ? "No. " + g.poll + " " : "") +
        plain(g.opponent) +
        " " +
        g.us +
        "–" +
        g.them
      : news.fixtures.some(
            (f) =>
              f.week === news.week - 1 &&
              (f.awayName === t.name || f.homeName === t.name),
          )
        ? "No confirmed final"
        : "Open date";
    const opponents = new Set(
      news.fixtures
        .filter(
          (f) =>
            f.week === news.week &&
            (f.homeName === t.name || f.awayName === t.name),
        )
        .map((f) => (f.homeName === t.name ? f.awayName : f.homeName)),
    );
    const opp = opponents.size === 1 ? [...opponents][0] : null;
    const other = opp ? opening.get(opp) : null;
    const next = opp
      ? "vs. " +
        plain(opp) +
        (other ? " (" + other.wins + "–" + other.losses + ")" : "")
      : opponents.size
        ? "Schedule under review"
        : "Open date on the schedule";
    const info = [
      t.overall ? "OVR " + t.overall : "",
      t.national ? "National #" + t.national : "",
      t.auto ? "CPU control" : "",
    ].filter(Boolean);
    const body = [
      info.join(" · "),
      "Week " +
        (news.week - 1) +
        " · " +
        result +
        "   →   Week " +
        news.week +
        " · " +
        next,
      takeaway(t, other, news.week - 1),
    ]
      .filter(Boolean)
      .join("\n");
    sections.push({ name, body });
  }
  for (const [title, direction] of [
    ["🚀 Biggest Risers", 1],
    ["📉 Biggest Slides", -1],
  ] as const) {
    const moves = teams
      .filter((t) => t.last != null && (t.last - t.rank) * direction > 0)
      .sort((a, b) => direction * (b.last! - b.rank - (a.last! - a.rank)));
    if (moves.length)
      sections.push({
        name: title,
        body: moves
          .filter(
            (t) =>
              Math.abs(t.last! - t.rank) >= 2 ||
              Math.abs(t.last! - t.rank) ===
                Math.abs(moves[0].last! - moves[0].rank),
          )
          .map((t) => plain(t.name) + " · #" + t.last + " → #" + t.rank)
          .join("\n"),
      });
  }
  return sections;
}
