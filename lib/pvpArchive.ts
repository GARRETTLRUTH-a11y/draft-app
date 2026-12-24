import { cpuMatch } from "./autopilot";
import { lineWeek, scored } from "./modelReport";
import { thisWeek } from "./playerWeek";
import { snowflake } from "./pvpStream";
import type { SeasonData, GenesisPickMatchup as Game } from "./season";

export type Batch = {
  year: number;
  stage: number;
  previous: number;
  trigger: string;
  retryAt: number;
  attempts: number;
  pending: string[];
  archived: number;
  skipped: number;
};
function pvp(room: SeasonData, g: Game) {
  return (
    !!g.id &&
    snowflake(g.threadId) &&
    !!g.awayTeam &&
    !!g.homeTeam &&
    g.awayTeam !== g.homeTeam &&
    g.seasonYear === room.seasonYear &&
    !g.cpuOnly &&
    !cpuMatch(room, g)
  );
}
function unique(games: Game[], g: Game) {
  return (
    games.filter((x) => x.threadId === g.threadId || x.id === g.id).length === 1
  );
}
export function completed(g: Game) {
  if (g.ruling?.kind === "reported" || g.ruling?.kind === "replay")
    return false;
  if (scored(g)) return true;
  return (
    g.status === "voided" &&
    (g.voidReason === "force_win" ||
      g.voidReason === "auto_sim" ||
      g.voidReason === "forfeit" ||
      g.ruling?.kind === "force" ||
      g.ruling?.kind === "forfeit")
  );
}
// The newest earlier week with PvP games survives a bye. Never sweep older
// history, and do not close a reopened thread when more lines are added.
export function queueArchive<T extends SeasonData>(
  room: T,
  posted: string[],
  now = Date.now(),
): T {
  const year = room.seasonYear,
    stage = room.currentWeek;
  const games = room.genesisPicks?.matchups ?? [];
  const batch = room.pvpArchive;
  if (
    !posted.length ||
    new Set(posted).size !== posted.length ||
    (batch?.year === year && batch.stage === stage) ||
    !posted.every((id) =>
      games.some(
        (g) =>
          g.threadId === id &&
          thisWeek(room, g) &&
          pvp(room, g) &&
          unique(games, g),
      ),
    )
  )
    return room;
  const prior = games.filter((g) => {
    const week = lineWeek(g);
    return (
      pvp(room, g) &&
      week != null &&
      Number.isInteger(week) &&
      week >= 0 &&
      week + 1 < stage &&
      !thisWeek(room, g)
    );
  });
  if (!prior.length) return room;
  const previous = Math.max(...prior.map((g) => lineWeek(g)! + 1));
  const pending = prior
    .filter(
      (g) => lineWeek(g)! + 1 === previous && unique(games, g) && completed(g),
    )
    .map((g) => g.threadId);
  if (!pending.length) return room;
  return {
    ...room,
    pvpArchive: {
      year,
      stage,
      previous,
      trigger: posted[0],
      retryAt: now + 120000,
      attempts: 0,
      pending,
      archived: 0,
      skipped: 0,
    },
  };
}
export function activeBatch(room: SeasonData) {
  const b = room.pvpArchive;
  if (
    !b ||
    b.year !== room.seasonYear ||
    b.stage !== room.currentWeek ||
    !(b.previous > 0 && b.previous < b.stage)
  )
    return;
  const games = room.genesisPicks?.matchups ?? [];
  if (
    !games.some(
      (g) =>
        g.threadId === b.trigger &&
        thisWeek(room, g) &&
        pvp(room, g) &&
        unique(games, g),
    )
  )
    return;
  return b;
}
export function archiveGame(room: SeasonData, b: Batch, id: string) {
  const games = room.genesisPicks?.matchups ?? [];
  return games.find(
    (g) =>
      g.threadId === id &&
      id !== b.trigger &&
      pvp(room, g) &&
      unique(games, g) &&
      !thisWeek(room, g) &&
      lineWeek(g) === b.previous - 1 &&
      completed(g),
  );
}
export function archiveReport(room: SeasonData) {
  const b = activeBatch(room);
  if (!b) return;
  return {
    archived: b.archived,
    skipped: b.skipped,
    pending: b.pending.length,
  };
}
