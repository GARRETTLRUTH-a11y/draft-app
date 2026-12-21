import { teamKey } from "./dynasty";
import { winner, loser, scoreLine, type News } from "./newsroom";
import type { Performance } from "./playerAwards";
import type { Division, WeeklyAwards } from "./weeklyAwards";

type Game = News["games"][number];
const margin = (g: Game) => winner(g).score - loser(g).score;
const total = (g: Game) => g.home.score + g.away.score;
export const plain = (s: string) =>
  s
    .replace(/[<>@_*~|\r\n\x60\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 185);
const name = (g: Game["away"]) => plain(g.name);
const ranked = (s: Game["away"]) =>
  (s.poll ? "No. " + s.poll + " " : "") + name(s);
export const athlete = (s: string) =>
  plain(s).replace(/^([A-Z])\.(?=[A-Z])/, "$1. ");
const count = (n: number) =>
  [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
  ][n] ?? String(n);
export const covered = (d: Division) =>
  d.games > 0 && !d.review && !d.waiting && d.covered === d.games;
function solo(d: Division | undefined, unit: "offense" | "defense") {
  return d && covered(d) && d[unit].length === 1 ? d[unit][0] : undefined;
}
// Keep player jokes and game facts tied to the correct school, opponent and score.
function playedForWinner(
  p: Performance | undefined,
  g: Game,
): p is Performance {
  const w = winner(g),
    l = loser(g);
  return (
    !!p &&
    teamKey(p.school) === teamKey(w.name) &&
    teamKey(p.opponent) === teamKey(l.name) &&
    p.score === "W " + w.score + "–" + l.score
  );
}
function positive(n: number | undefined): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}
function receiving(p?: Performance) {
  const f = p?.figures;
  if (
    !p ||
    !f ||
    !positive(f.receiveReceptions) ||
    !positive(f.receivingYards) ||
    !positive(f.receiveTouchdowns) ||
    f.receiveTouchdowns > f.receiveReceptions
  )
    return null;
  return {
    name: athlete(p.name),
    td: f.receiveTouchdowns,
    yards: f.receivingYards,
    catches: f.receiveReceptions,
  };
}
function headline(slate: Game[], off?: Performance) {
  const game = slate.find((g) => playedForWinner(off, g));
  const r = receiving(off);
  if (game && r && r.td >= 3 && r.td * 6 <= winner(game).score) {
    return (
      r.name +
      " caught " +
      count(r.td) +
      " touchdowns. " +
      name(loser(game)) +
      "’s secondary caught the replay."
    );
  }
  const upset = slate.find((g) => g.upset);
  if (upset)
    return (
      ranked(loser(upset)) +
      " brought the ranking. " +
      name(winner(upset)) +
      " brought the receipts."
    );
  const big = slate.at(-1);
  if (!big) return null;
  const w = name(winner(big)),
    l = name(loser(big));
  if (!loser(big).score)
    return l + " made the scoreboard. Right there next to the zero.";
  if (margin(big) >= 28)
    return (
      w +
      " won by " +
      margin(big) +
      ". " +
      l +
      " might want to turn off the group chat."
    );
  if (margin(big) <= 3)
    return (
      w + " gets the bragging rights. " + l + " gets a week of second-guessing."
    );
  return w + " has the win. " + l + " has a long week in the group chat.";
}
// Prefer the heaviest ranked defeat. With no ranked losers, feature an
// unranked result only if it was a clear rout.
function letdown(slate: Game[]) {
  const pool = slate.filter((g) => loser(g).poll);
  const g = (pool.length ? pool : slate.filter((g) => margin(g) >= 21)).sort(
    (x, y) =>
      margin(y) - margin(x) || (loser(x).poll ?? 99) - (loser(y).poll ?? 99),
  )[0];
  if (!g)
    return slate.length
      ? "Nobody gets the call this week. No ranked team lost in PvP and every margin was under 21."
      : null;
  const w = winner(g),
    l = loser(g),
    gap = margin(g);
  if (gap >= 15 && gap % 7 === 1)
    return (
      "Give " +
      ranked(l) +
      " another " +
      (gap - 1) +
      " points and " +
      ranked(w) +
      " still wins, " +
      w.score +
      "–" +
      (w.score - 1) +
      "."
    );
  if (g.upset)
    return (
      ranked(l) +
      " lost to " +
      ranked(w) +
      " by " +
      gap +
      (gap === 1 ? " point." : " points.")
    );
  return (
    ranked(l) +
    " finished " +
    gap +
    (gap === 1 ? " point" : " points") +
    " behind " +
    ranked(w) +
    "."
  );
}
function oddity(slate: Game[], off?: Performance, cpu?: Performance) {
  const a = receiving(off),
    b = receiving(cpu);
  if (a && b && a.yards + b.yards >= 350 && a.td + b.td >= 5) {
    const catches = a.catches + b.catches,
      td = a.td + b.td;
    return (
      a.name +
      " and " +
      b.name +
      " scored on " +
      td +
      " of their " +
      catches +
      " catches and piled up " +
      (a.yards + b.yards) +
      " receiving yards."
    );
  }
  if (a && a.catches >= 3 && a.yards / a.catches >= 25)
    return (
      a.name +
      " averaged " +
      (a.yards / a.catches).toFixed(1) +
      " yards per catch on " +
      a.catches +
      " receptions."
    );
  const high = slate.toSorted((x, y) => total(y) - total(x))[0];
  const low = slate.toSorted((x, y) => total(x) - total(y))[0];
  if (high && low && total(high) >= total(low) * 2)
    return (
      name(winner(high)) +
      " and " +
      name(loser(high)) +
      " combined for " +
      total(high) +
      " points. " +
      name(winner(low)) +
      " and " +
      name(loser(low)) +
      " combined for " +
      total(low) +
      "."
    );
  const shut = slate.filter((g) => loser(g).score === 0);
  if (shut.length)
    return (
      shut.map((g) => name(winner(g))).join(" and ") +
      " held the opposition scoreless."
    );
  const points = slate.reduce((n, g) => n + total(g), 0);
  return slate.length
    ? "The " +
        slate.length +
        " PvP " +
        (slate.length === 1 ? "game produced " : "games produced ") +
        points +
        " points. Winners accounted for " +
        slate.reduce((n, g) => n + winner(g).score, 0) +
        " of them."
    : null;
}
const topTen = (g: Game) =>
  (g.home.poll ?? 99) <= 10 && (g.away.poll ?? 99) <= 10;
function capsule(g: Game, slate: Game[], def?: Performance, off?: Performance) {
  const w = winner(g),
    l = loser(g),
    a = name(w),
    b = name(l),
    gap = margin(g);
  const closest =
    slate.length > 1 && slate.every((x) => x === g || margin(x) > gap);
  const widest =
    slate.length > 1 && slate.every((x) => x === g || margin(x) < gap);
  const high =
    slate.length > 1 && slate.every((x) => x === g || total(x) < total(g));
  const tied = slate.find((x) => x !== g && loser(x).score === l.score);
  const interceptions = def?.figures?.defenseInterceptions;
  if (playedForWinner(def, g) && positive(interceptions) && interceptions >= 2)
    return (
      athlete(def.name) +
      " picked off " +
      count(interceptions) +
      " passes" +
      (positive(def.figures?.defenseTotalTackles)
        ? " and made " + def.figures.defenseTotalTackles + " tackles"
        : "") +
      (widest ? " in the week’s biggest PvP win." : " against " + b + ".")
    );
  if (g.upset && total(g) >= 70 && l.score >= 28)
    return (
      b +
      " scored " +
      l.score +
      " and still lost. " +
      (high
        ? "The two teams combined for a PvP-high " + total(g) + " points."
        : a + " won a " + total(g) + "-point shootout.")
    );
  if (topTen(g) && w.score > 2 * l.score && l.score > 0)
    return (
      a +
      " more than doubled " +
      b +
      "’s score in " +
      (slate.filter(topTen).length === 1 ? "the week’s only" : "a") +
      " top-10 PvP matchup."
    );
  if (closest && gap <= 8)
    return (
      a +
      " escaped by " +
      count(gap) +
      " " +
      (gap === 1 ? "point" : "points") +
      " in the week’s closest PvP finish."
    );
  if (tied && l.score <= 14 && slate.every((x) => loser(x).score >= l.score))
    return (
      a +
      " held " +
      b +
      " to " +
      l.score +
      ", tied with " +
      name(loser(tied)) +
      " for the fewest points on the PvP slate."
    );
  if (playedForWinner(off, g) && off.figures) {
    const f = off.figures;
    if (positive(f.rushYards) && f.rushYards >= 100)
      return (
        athlete(off.name) +
        " ran for " +
        f.rushYards +
        " yards as " +
        a +
        " put up " +
        w.score +
        " points."
      );
    if (positive(f.passYards) && f.passYards >= 250)
      return (
        athlete(off.name) +
        " threw for " +
        f.passYards +
        " yards in a " +
        gap +
        "-point win over " +
        b +
        "."
      );
  }
  if (!l.score)
    return (
      a + " shut out " + b + " and scored " + w.score + " unanswered points."
    );
  if (g.upset)
    return (
      a +
      " took down " +
      ranked(l) +
      " by " +
      gap +
      (gap === 1 ? " point." : " points.")
    );
  if (high)
    return (
      a +
      " and " +
      b +
      " combined for a PvP high of " +
      total(g) +
      " points this week."
    );
  if (widest)
    return a + " won by " + gap + ", the largest PvP margin of the week.";
  if (gap <= 3)
    return (
      "Just " +
      count(gap) +
      (gap === 1 ? " point separated " : " points separated ") +
      a +
      " and " +
      b +
      " at the final whistle."
    );
  if (gap <= 8)
    return (
      b + " finished within one score, " + gap + " points short of " + a + "."
    );
  return (
    a +
    " scored " +
    w.score +
    " of the game’s " +
    total(g) +
    " points and won by " +
    gap +
    "."
  );
}

export function weeklyStories(pvp: Game[], awards: WeeklyAwards | null) {
  const slate = pvp.toSorted(
    (a, b) => margin(a) - margin(b) || total(b) - total(a),
  );
  const off = solo(awards?.pvp, "offense"),
    def = solo(awards?.pvp, "defense"),
    cpu = solo(awards?.cpu, "offense");
  return {
    headline: headline(slate, off),
    disappointment: letdown(slate),
    stat: oddity(
      slate,
      slate.some((g) => playedForWinner(off, g)) ? off : undefined,
      cpu,
    ),
    games: slate.map((g) => ({
      score: plain(scoreLine(g)),
      story: capsule(g, slate, def, off),
      upset: g.upset,
    })),
  };
}
