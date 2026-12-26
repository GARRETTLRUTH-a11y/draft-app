import type { SeasonData, GenesisPickMatchup as Match } from "./season";
import { teamKey } from "./dynasty";
import { lineWeek, scored } from "./modelReport";
import { cpuMatch } from "./autopilot";

export const decisions = {
  reported: "Disconnect reported",
  replay: "Replay pending",
  accept: "Disconnect · score accepted",
  played: "Replay completed",
  force: "⛔️ Force Win/Loss",
  sim: "✳️ Fair Sim",
  forfeit: "Forfeit",
  void: "Game voided",
} as const;
export type Decision = keyof typeof decisions;
export type Ruling = {
  kind: Decision;
  at: string;
  note: string;
  quarter?: string;
  clock?: string;
  stream?: string;
  winner?: string;
};
export function pendingRuling(m: Match) {
  return m.ruling?.kind === "reported" || m.ruling?.kind === "replay";
}
export function accepted(m?: Match) {
  return (
    !!m &&
    (m.ruling?.kind === "accept" || m.ruling?.kind === "played") &&
    scored(m)
  );
}
export function findRuling(
  room: Pick<SeasonData, "genesisPicks">,
  year: number,
  week: number,
  away: string,
  home: string,
) {
  const pair = [teamKey(away), teamKey(home)].sort().join("|");
  const matches = (room.genesisPicks?.matchups || []).filter(
    (m) =>
      m.ruling &&
      !m.cpuOnly &&
      m.seasonYear === year &&
      lineWeek(m) === week &&
      [teamKey(m.awayTeam), teamKey(m.homeTeam)].sort().join("|") === pair,
  );
  return matches.length === 1 ? matches[0] : undefined;
}
export function officialScore(m: Match | undefined, away: string) {
  if (!m || !accepted(m)) return;
  const swap = teamKey(m.awayTeam) !== teamKey(away);
  return {
    away: (swap ? m.finalHomeScore : m.finalAwayScore)!,
    home: (swap ? m.finalAwayScore : m.finalHomeScore)!,
  };
}
export function rulingBoard(room: SeasonData, version: string) {
  return {
    version,
    games: (room.genesisPicks?.matchups || [])
      .filter(
        (m) =>
          !m.cpuOnly &&
          !cpuMatch(room, m) &&
          (m.ruling || m.status !== "voided"),
      )
      .map((m) => ({
        id: m.id,
        year: m.seasonYear,
        week: lineWeek(m),
        away: m.awayTeam,
        home: m.homeTeam,
        status: m.status,
        awayScore: m.finalAwayScore,
        homeScore: m.finalHomeScore,
        ruling: m.ruling,
        previous: m.previousRulings || [],
        picks: Object.keys(m.picks || {}).length + (m.marketPicks?.length ?? 0),
        created: m.createdAt,
      }))
      .sort(
        (a, b) =>
          Number(!!b.ruling && ["reported", "replay"].includes(b.ruling.kind)) -
            Number(
              !!a.ruling && ["reported", "replay"].includes(a.ruling.kind),
            ) ||
          b.year - a.year ||
          (b.week ?? -1) - (a.week ?? -1) ||
          b.created.localeCompare(a.created),
      ),
  };
}
export type RulingBoard = ReturnType<typeof rulingBoard>;
