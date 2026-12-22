import { cpuAt } from "./autopilot";
import {
  setReadySource,
  readyPlayerIdsForWeek,
  type SeasonData,
} from "./season";

export type StatusField = "ready" | "noResponse24h" | "onVacation";
export type StatusEdit = {
  version: string;
  year: number;
  stage: number;
  player: number;
  team: string;
  field: StatusField;
  enabled: boolean;
};

export function editCheckIn(
  room: SeasonData,
  version: string,
  input: StatusEdit,
): SeasonData | null {
  if (
    !input ||
    !version ||
    input.version !== version ||
    input.year !== room.seasonYear ||
    input.stage !== room.currentWeek ||
    typeof input.enabled !== "boolean"
  )
    return null;
  const matches = room.players.filter((p) => p.id === input.player);
  const p = matches[0];
  if (matches.length !== 1 || !p.team || p.team !== input.team) return null;
  const { field, enabled } = input;
  if (field === "ready") {
    if (
      cpuAt(room, p.team, room.currentWeek) ||
      readyPlayerIdsForWeek(room, room.currentWeek).includes(p.id) === enabled
    )
      return null;
    return setReadySource(
      room,
      p.id,
      room.currentWeek,
      enabled ? "Commissioner" : null,
    );
  }
  if (field !== "onVacation" && field !== "noResponse24h") return null;
  if (Boolean(p[field]) === enabled) return null;
  return {
    ...room,
    players: room.players.map((row) =>
      row.id === p.id ? { ...row, [field]: enabled } : row,
    ),
  };
}

export function checkInBoard(room: SeasonData, version: string) {
  const {
    players,
    seasonYear,
    currentWeek,
    periodLabel,
    extensionRequests,
    cpuTerms,
    seasonTitle,
  } = room;
  const data: SeasonData = {
    advanceWindow: room.advanceWindow,
    players,
    seasonYear,
    currentWeek,
    periodLabel,
    cpuTerms,
    seasonTitle,
    readyPlayerIdsByWeek: {
      [currentWeek]: readyPlayerIdsForWeek(room, currentWeek),
    },
    readySourcesByWeek: {
      [currentWeek]: room.readySourcesByWeek?.[currentWeek] ?? {},
    },
    extensionRequests: extensionRequests.filter((r) => r.week === currentWeek),
  };
  return { room: data, version };
}
export type CheckInBoard = ReturnType<typeof checkInBoard>;
