import { records, type Result } from "./records";
import type { LeagueHistory } from "./leagueHistory";

export type Plaque = {
  name: string;
  classYear: number;
  note: string;
  status: "nominee" | "inducted";
};
export type Decision = { id: string; coach: string | null };
export type Register = {
  revision: number;
  hall: Plaque[];
  credits: Decision[];
};
export type Change = (
  | { action: "save"; entry: Plaque }
  | { action: "remove"; name: string }
  | { action: "credit"; id: string; coach: string | null }
  | { action: "reset"; id: string }
) & { revision: number; season: number };
export type Trophy = LeagueHistory["titles"][number] & {
  id: string;
  coach: string | null;
  basis: string;
  evidence: { name: string; reason: string }[];
  manual: boolean;
};
export type LegacyFeed = Pick<
  LeagueHistory,
  "season" | "syncedAt" | "fresh" | "games" | "honorsAvailable" | "missing"
> & {
  coaches: { name: string; current: string | null }[];
  trophies: Trophy[];
  hall: Plaque[];
  revision: number | null;
};
export const weights = { pvp: 2, cpu: 1, national: 10, conference: 4 };
export function careers(d: LegacyFeed) {
  const results = new Map(records(d.games, "Coaches").map((t) => [t.name, t]));
  return d.coaches
    .map(({ name, current }) => {
      const r = results.get(name) ?? {
        wins: 0,
        losses: 0,
        pvpWins: 0,
        pvpLosses: 0,
        run: 0,
        best: 0,
        teams: [] as string[],
        pf: 0,
        pa: 0,
        games: [] as Result[],
        pct: 0,
      };
      const honors = d.trophies.filter((t) => t.coach === name);
      const national = honors.filter((t) => t.national).length;
      const conference = honors.length - national;
      const cpu = r.wins - r.pvpWins;
      const points =
        r.pvpWins * weights.pvp +
        cpu * weights.cpu +
        national * weights.national +
        conference * weights.conference;
      const years = [
        ...new Set([
          ...r.games.map((g) => g.year),
          ...honors.map((h) => h.year),
        ]),
      ].sort((a, b) => b - a);
      const seasons = years.map((year) => {
        const games = r.games.filter((g) => g.year === year);
        const personal = games.map((g) => (g.a.coach === name ? g.a : g.b));
        const wins = personal.filter(
          (t, i) => t.score > Math.min(games[i].a.score, games[i].b.score),
        ).length;
        const teams = [
          ...new Set([
            ...personal.map((t) => t.team),
            ...honors.filter((h) => h.year === year).map((h) => h.winner),
          ]),
        ];
        return { year, teams, wins, losses: games.length - wins, games };
      });
      const plaque = d.hall.find((p) => p.name === name);
      return {
        ...r,
        name,
        current,
        points,
        conference,
        national,
        cpu,
        honors,
        seasons,
        plaque,
      };
    })
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.pvpWins - a.pvpWins ||
        b.pct - a.pct ||
        a.name.localeCompare(b.name),
    )
    .map((r, i) => ({ ...r, rank: i + 1 }));
}
export type Career = ReturnType<typeof careers>[number];

// Historical school ownership alone is not sufficient to claim a title.
export function trophyCase(d: LegacyFeed, name: string, team: string) {
  const normalized = name.trim().replace(/\s+/g, " ");
  const coach = careers(d).find(
    (c) => c.name === normalized && c.current === team,
  );
  if (!coach) return null;
  return {
    name,
    team,
    season: d.season,
    partial: !d.honorsAvailable || !!d.missing.length || !d.fresh,
    wins: coach.wins,
    losses: coach.losses,
    best: coach.best,
    pvpWins: coach.pvpWins,
    pvpLosses: coach.pvpLosses,
    titles: coach.honors.map(
      ({ id, year, national, conference, winner, loser, score }) => ({
        id,
        year,
        national,
        conference,
        winner,
        loser,
        score,
      }),
    ),
  };
}
export type TrophyCaseData = NonNullable<ReturnType<typeof trophyCase>>;
