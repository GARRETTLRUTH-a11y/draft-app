import { cpuAt, cpuMatch } from "./autopilot";
import { teamKey, weekNumber } from "./dynasty";
import { AdvancedPeriod, preAdvance } from "./preAdvance";
import { groups } from "./rtaActions";
import { pendingRuling } from "./rulings";
import { lineWeek } from "./modelReport";
import type { readSnapshot } from "./readDynasty";
import type { WeeklyRoom } from "./weekPrep";
import type { SeasonData } from "./season";

export type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;
export function scheduleAudit(
  room: SeasonData,
  games: Snapshot["schedule"]["data"],
) {
  const rows = room.players
    .filter((p) => p.team && !cpuAt(room, p.team, room.currentWeek))
    .map((p) => ({
      team: p.team!,
      home: 0,
      away: 0,
      opponents: [] as { week: number; team: string }[],
      conflicts: [] as number[],
    }));
  const teams = new Map(rows.map((r) => [teamKey(r.team), r]));
  const seen = new Set<string>();
  for (const game of games) {
    const w = weekNumber(game.displayed_week, room.seasonYear);
    if (
      game.season !== room.seasonYear ||
      game.kind !== "user_vs_user" ||
      w === null ||
      w < 0 ||
      w > 15
    )
      continue;
    const home = teams.get(teamKey(game.home.team)),
      away = teams.get(teamKey(game.away.team));
    if (
      !home ||
      !away ||
      home === away ||
      cpuAt(room, home.team, w + 1) ||
      cpuAt(room, away.team, w + 1)
    )
      continue;
    const id = [w, home.team, away.team].join("/");
    if (seen.has(id)) continue;
    seen.add(id);
    for (const row of [home, away]) {
      if (row.opponents.some((o) => o.week === w)) row.conflicts.push(w);
      row.opponents.push({
        week: w,
        team: row === home ? away.team : home.team,
      });
    }
    home.home++;
    away.away++;
  }
  return rows
    .map((r) => ({
      ...r,
      opponents: r.opponents.sort((a, b) => a.week - b.week),
      repeats: [
        ...new Set(
          r.opponents
            .filter((o, i, a) => a.findIndex((x) => x.team === o.team) < i)
            .map((o) => o.team),
        ),
      ],
    }))
    .sort(
      (a, b) =>
        a.opponents.length - b.opponents.length || a.team.localeCompare(b.team),
    );
}
export function waitingCoaches(
  room: SeasonData,
  gameReady: number[],
  autoIds: number[] = [],
) {
  const waiting = groups(room, gameReady).waiting;
  return room.players.filter(
    (p) =>
      p.team &&
      !autoIds.includes(p.id) &&
      waiting.includes(p.team) &&
      room.players.filter((a) => a.team === p.team).length === 1 &&
      !room.extensionRequests.some(
        (e) =>
          e.week === room.currentWeek &&
          e.playerId === p.id &&
          ["pending", "granted"].includes(e.status),
      ),
  );
}
export function statusCheck(
  room: WeeklyRoom,
  snap: Snapshot | null,
  league: number,
  now = Date.now(),
) {
  const issues: string[] = [];
  for (const m of room.genesisPicks?.matchups || []) {
    if (m.seasonYear !== room.seasonYear || m.cpuOnly || cpuMatch(room, m))
      continue;
    const title = m.awayTeam + " at " + m.homeTeam;
    if (
      m.watch?.notice ||
      m.watch?.sync ||
      m.pickSyncPending ||
      m.kickoffProposal?.dirty
    )
      issues.push("Discord sync pending · " + title);
    if (
      pendingRuling(m) ||
      (m.watch?.review && m.status !== "settled" && m.status !== "voided")
    )
      issues.push("Review result · " + title);
  }
  const reserved = Object.values(room.weekDeliveries || {}).filter(
    (x) => x === "reserved",
  ).length;
  if (reserved)
    issues.push(reserved + " weekly posts need delivery verification.");
  try {
    if (!snap) throw Error();
    const {
      data: d,
      verified,
      autoIds,
      gameReady,
    } = preAdvance(room, snap, league, {}, now);
    const valid =
      verified && d.stage === room.currentWeek && d.year === room.seasonYear;
    const ready =
      valid &&
      d.complete &&
      d.total > 0 &&
      d.ready === d.total &&
      d.finals === d.scheduled &&
      !issues.length;
    return {
      valid,
      advancedTo: null,
      ready,
      issues: [...new Set([...issues, ...d.alerts])],
      summary: {
        label: d.label,
        syncedAt: d.syncedAt,
        ready: d.ready,
        total: d.total,
        finals: d.finals,
        scheduled: d.scheduled,
      },
      gameReady: valid ? gameReady : [],
      autoIds,
    };
  } catch (error) {
    return {
      advancedTo:
        error instanceof AdvancedPeriod && error.distance === 1
          ? error.label
          : null,
      valid: false,
      ready: false,
      issues: [
        error instanceof AdvancedPeriod
          ? error.message
          : "Cannot verify the current Dynasty week. Check sync and Post Advance Check.",
        ...issues,
      ],
      summary: null,
      gameReady: [] as number[],
      autoIds: [] as number[],
    };
  }
}
type Observation = {
  name: string;
  team: string;
  first: number;
  ready: number | null;
  missed: boolean;
  extensions: number;
  silent: boolean;
  confirm: number[];
  disconnects: number;
  scheduled: number;
  games: number;
};
export type Observations = Record<string, Observation[]>;
export function observe(
  room: SeasonData,
  gameReady: number[],
  previous: Observations,
  now: number,
  autoIds: number[] = [],
): Observations {
  const stage = room.currentWeek;
  const old = previous[stage] || [];
  const ready = groups(room, gameReady).ready;
  const deadline = Date.parse(room.advanceWindow?.exactAt || "");
  const weekly = (room.genesisPicks?.matchups || []).filter(
    (g) =>
      g.seasonYear === room.seasonYear &&
      lineWeek(g) === stage - 1 &&
      !g.cpuOnly &&
      !cpuMatch(room, g),
  );
  const rows = room.players.flatMap((p) => {
    const team = p.team;
    if (
      !team ||
      autoIds.includes(p.id) ||
      p.onVacation ||
      cpuAt(room, team, stage)
    )
      return [];
    const prior = old.find((x) => x.name === p.name && x.team === team);
    const done = ready.includes(team);
    const games = weekly.filter((g) =>
      [g.homeTeam, g.awayTeam].some((t) => teamKey(t) === teamKey(team)),
    );
    const ex = room.extensionRequests.filter(
      (x) => x.playerId === p.id && x.week === stage,
    );
    const first = prior?.first ?? now;
    const confirm = games.flatMap((g) => {
      const side = teamKey(g.awayTeam) === teamKey(team) ? "away" : "home";
      const p = g.kickoffProposal;
      if (!p?.openedAt || !p.respondedAt?.[side]) return [];
      const delta = p.respondedAt[side]! - p.openedAt;
      return delta >= 0 && delta < 14 * 86400000 ? [delta] : [];
    });
    return [
      {
        name: p.name,
        team,
        first,
        ready: done ? (prior?.ready ?? now) : null,
        missed:
          !!prior?.missed ||
          (!done &&
            first < deadline &&
            deadline < now &&
            !ex.some((x) => x.status === "pending")),
        extensions: ex.length,
        silent: !!p.noResponse24h,
        disconnects: games.filter((g) =>
          [g.ruling, ...(g.previousRulings || [])].some(
            (r) =>
              r && ["reported", "accept", "replay", "played"].includes(r.kind),
          ),
        ).length,
        confirm,
        scheduled: games.filter((g) => g.scheduledKickoffAt).length,
        games: games.length,
      },
    ];
  });
  return { ...previous, [stage]: rows };
}
export function accountability(history: Observations) {
  const all = Object.values(history).flat();
  const avg = (values: number[]) =>
    values.length
      ? Math.round(values.reduce((a, b) => a + b, 0) / values.length / 60000)
      : null;
  return [...new Set(all.map((x) => x.name))]
    .map((name) => {
      const list = all.filter((x) => x.name === name);
      const timed = list.flatMap((x) =>
        x.ready && x.ready > x.first ? [x.ready - x.first] : [],
      );
      return {
        name,
        team: list.at(-1)!.team,
        weeks: list.length,
        checkIn: avg(timed),
        samples: timed.length,
        missed: list.filter((x) => x.missed).length,
        silent: list.filter((x) => x.silent).length,
        extensions: list.reduce((s, x) => s + x.extensions, 0),
        disconnects: list.reduce((s, x) => s + x.disconnects, 0),
        response: avg(list.flatMap((x) => x.confirm)),
        scheduled: list.reduce((s, x) => s + x.scheduled, 0),
        games: list.reduce((s, x) => s + x.games, 0),
      };
    })
    .sort((a, b) => b.missed - a.missed || a.team.localeCompare(b.team));
}
