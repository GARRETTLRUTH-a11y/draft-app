export type Participant = {
  team: string;
  coach: string | null;
  score: number;
  conference: string | null;
  human: boolean;
};
export type Result = {
  ruling?: string;
  awarded?: boolean;
  year: number;
  stage: string;
  order: number;
  a: Participant;
  b: Participant;
  pvp: boolean;
  source: "Dynasty" | "Room" | "Championship";
};
export type Mode = "Coaches" | "Schools";
export const label = (p: Participant, mode: Mode) =>
  p.human ? (mode === "Schools" ? p.team : p.coach) : null;

export function records(games: Result[], mode: Mode) {
  const all = new Map<
    string,
    {
      name: string;
      wins: number;
      losses: number;
      pvpWins: number;
      pvpLosses: number;
      run: number;
      best: number;
      teams: Set<string>;
      pf: number;
      pa: number;
      games: Result[];
    }
  >();
  for (const g of games) {
    for (const [us, them] of [
      [g.a, g.b],
      [g.b, g.a],
    ]) {
      const name = label(us, mode);
      if (!name) continue;
      const r = all.get(name) ?? {
        name,
        wins: 0,
        losses: 0,
        pvpWins: 0,
        pvpLosses: 0,
        run: 0,
        best: 0,
        teams: new Set<string>(),
        pf: 0,
        pa: 0,
        games: [] as Result[],
      };
      const win = us.score > them.score;
      r.teams.add(us.team);
      r.games.push(g);
      if (win) {
        r.wins++;
        if (g.pvp) r.pvpWins++;
      } else {
        r.losses++;
        if (g.pvp) r.pvpLosses++;
      }
      r.run = win ? Math.max(0, r.run) + 1 : Math.min(0, r.run) - 1;
      r.best = Math.max(r.best, r.run);
      if (!g.awarded) {
        r.pf += us.score;
        r.pa += them.score;
      }
      all.set(name, r);
    }
  }
  return [...all.values()]
    .map((r) => ({ ...r, teams: [...r.teams], pct: r.wins / r.games.length }))
    .sort(
      (a, b) =>
        b.wins - a.wins || b.pct - a.pct || a.name.localeCompare(b.name),
    );
}
export function rivalries(games: Result[], mode: Mode) {
  const pairs = new Map<
    string,
    {
      left: string;
      right: string;
      wins: number;
      losses: number;
      games: Result[];
    }
  >();
  for (const g of games) {
    const x = label(g.a, mode),
      y = label(g.b, mode);
    if (!g.pvp || !x || !y || x === y) continue;
    const [left, right] = [x, y].sort();
    const key = JSON.stringify([left, right]);
    const r = pairs.get(key) ?? {
      left,
      right,
      wins: 0,
      losses: 0,
      games: [] as Result[],
    };
    r.games.push(g);
    if ((g.a.score > g.b.score ? x : y) === left) r.wins++;
    else r.losses++;
    pairs.set(key, r);
  }
  return [...pairs.values()]
    .map((r) => {
      const games = [...r.games].sort(
        (a, b) => a.year - b.year || a.order - b.order,
      );
      const history = games.map((game) => {
        const { a, b } = game;
        const [w, l] = a.score > b.score ? [a, b] : [b, a];
        return {
          winner: label(w, mode)!,
          margin: w.score - l.score,
          awarded: !!game.awarded,
          score: game.awarded
            ? "Awarded win"
            : w.score + "–" + l.score + (game.ruling ? "*" : ""),
          stage: game.year + " · " + game.stage,
        };
      });
      const last = history[history.length - 1];
      const played = history.filter((g) => !g.awarded);
      let streak = 0;
      for (
        let i = history.length - 1;
        i >= 0 && history[i].winner === last.winner;
        i--
      )
        streak++;
      return {
        ...r,
        games,
        last,
        streak,
        margin: played.length
          ? played.reduce((sum, g) => sum + g.margin, 0) / played.length
          : null,
        biggest: !played.length
          ? null
          : played.reduce((best, g) => (g.margin >= best.margin ? g : best)),
      };
    })
    .sort(
      (a, b) =>
        b.games.length - a.games.length ||
        Math.abs(a.wins - a.losses) - Math.abs(b.wins - b.losses) ||
        a.left.localeCompare(b.left),
    );
}
export function conferences(games: Result[]) {
  const all = new Map<
    string,
    { name: string; wins: number; losses: number; diff: number }
  >();
  let counted = 0,
    missing = 0;
  for (const g of games) {
    if (!g.pvp) continue;
    if (!g.a.conference || !g.b.conference) {
      missing++;
      continue;
    }
    if (g.a.conference === g.b.conference) continue;
    counted++;
    for (const [us, them] of [
      [g.a, g.b],
      [g.b, g.a],
    ]) {
      const name = us.conference!;
      const r = all.get(name) ?? { name, wins: 0, losses: 0, diff: 0 };
      if (us.score > them.score) r.wins++;
      else r.losses++;
      if (!g.awarded) r.diff += us.score - them.score;
      all.set(name, r);
    }
  }
  return {
    counted,
    missing,
    rows: [...all.values()]
      .map((t) => ({ ...t, pct: t.wins / (t.wins + t.losses) }))
      .sort((a, b) => b.pct - a.pct || b.wins - a.wins || b.diff - a.diff),
  };
}
