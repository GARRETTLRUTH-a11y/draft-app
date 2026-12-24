import { teamKey, weekNumber, ReviewError } from "./dynasty";
import { CFB_TEAMS } from "./cfbTeams";
import { formatWeekLabel, type SeasonData, type CoachEvent } from "./season";
import { cpuAt, setCpu } from "./autopilot";

export type Edit =
  | { action: "add"; name: string; team: string }
  | { action: "move"; id: number; team: string }
  | { action: "delete"; id: number };
const norm = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();
export function changeRoster(room: SeasonData, input: Edit, now = new Date()) {
  if (!input || !["add", "move", "delete"].includes(input.action))
    throw new ReviewError("Choose a roster action.");
  const player =
    input.action === "add"
      ? undefined
      : room.players.find((p) => p.id === input.id);
  if (input.action !== "add" && !player)
    throw new ReviewError("Refresh the roster and select a coach.");
  const team =
    input.action === "delete"
      ? null
      : CFB_TEAMS.find((t) => t.name === input.team)?.name;
  if (input.action !== "delete" && !team)
    throw new ReviewError("Choose a school from the list.");
  if (team && room.players.some((p) => teamKey(p.team) === teamKey(team)))
    throw new ReviewError("That school already has a coach.");
  const name =
    input.action === "add" && typeof input.name === "string"
      ? input.name.trim().replace(/\s+/g, " ")
      : player?.name;
  if (
    !name ||
    (input.action === "add" &&
      (name.length > 48 ||
        /[<>@\u0000-\u001f]/.test(name) ||
        room.players.some((p) => norm(p.name) === norm(name))))
  )
    throw new ReviewError(
      "Use a unique coach name of 1–48 characters without mentions.",
    );
  const from = player?.team ?? null;
  const teams = [from, team].filter(Boolean).map((t) => teamKey(t!));
  const games = (room.genesisPicks?.matchups ?? []).filter(
    (m) =>
      m.seasonYear === room.seasonYear &&
      [m.awayTeam, m.homeTeam].some((t) => teams.includes(teamKey(t))),
  );
  if (games.some((g) => g.status === "open" || g.status === "locked"))
    throw new ReviewError(
      "Settle or void the affected PvP line before changing its coaches.",
    );
  const stage = room.currentWeek;
  const afterFinal =
    games.some(
      (g) =>
        g.status === "settled" &&
        (g.seasonWeek ??
          (weekNumber(g.stage || "", room.seasonYear) ?? -2) + 1) === stage,
    ) ||
    !!(
      room.lastWeekReview?.year === room.seasonYear &&
      room.lastWeekReview.stage === stage &&
      room.lastWeekReview.games.some(
        (g) =>
          g.final && [g.home, g.away].some((t) => teams.includes(teamKey(t))),
      )
    );
  const id =
    player?.id ??
    1 +
      Math.max(
        0,
        ...room.players.map((p) => p.id),
        ...(room.coachEvents ?? []).map((e) => e.player),
        ...Object.values(room.readyPlayerIdsByWeek).flat(),
      );
  const event: CoachEvent = {
    syncRole: input.action !== "delete",
    action: input.action,
    player: id,
    name,
    from,
    to: team ?? null,
    at: now.toISOString(),
    year: room.seasonYear,
    stage,
    label: room.periodLabel?.trim() || formatWeekLabel(stage),
    afterFinal,
  };
  let next: SeasonData = {
    ...room,
    coachEvents: [...(room.coachEvents ?? []), event],
    dynastyWeek: undefined,
  };
  if (from && cpuAt(room, from, stage)) next = setCpu(next, from, false);
  if (team && cpuAt(room, team, stage)) next = setCpu(next, team, false);
  if (input.action === "add")
    next.players = [...room.players, { id, name, team: team! }];
  else if (input.action === "move") {
    next.players = room.players.map((p) =>
      p.id === id
        ? {
            ...p,
            team: team!,
            overallRating: undefined,
            offenseRating: undefined,
            defenseRating: undefined,
          }
        : p,
    );
  } else {
    next.players = room.players.filter((p) => p.id !== id);
    next.readyPlayerIdsByWeek = {
      ...room.readyPlayerIdsByWeek,
      [stage]: (room.readyPlayerIdsByWeek[stage] ?? []).filter((x) => x !== id),
    };
    const sources = { ...room.readySourcesByWeek?.[stage] };
    delete sources[id];
    next.readySourcesByWeek = { ...room.readySourcesByWeek, [stage]: sources };
    next.extensionRequests = room.extensionRequests.filter(
      (e) => e.playerId !== id || e.week !== stage,
    );
  }
  return next;
}
