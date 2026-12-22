import { cpuAt, cpuMatch } from "./autopilot";
import { teamKey, type WeekGame } from "./dynasty";
import {
  formatWeekLabel,
  type GenesisPickMatchup,
  type SeasonData,
} from "./season";

export function thisWeek(room: SeasonData, m: GenesisPickMatchup) {
  if (m.seasonYear !== room.seasonYear) return false;
  if (m.seasonWeek != null) return m.seasonWeek === room.currentWeek;
  const week = room.periodLabel?.trim() || formatWeekLabel(room.currentWeek);
  return m.stage?.trim()
    ? m.stage.trim() === week
    : !!m.threadName?.includes(`(${week}, ${room.seasonYear})`);
}

export function plays(team: string | undefined, away: string, home: string) {
  return !!team && [teamKey(away), teamKey(home)].includes(teamKey(team));
}

export function kickoffClosed(m: GenesisPickMatchup, now = Date.now()) {
  return (
    !!m.lockedAt ||
    (!!m.scheduledKickoffAt &&
      m.autoLockAtKickoff !== false &&
      !(Date.parse(m.scheduledKickoffAt) > now))
  );
}

export function gameStatus(
  m: GenesisPickMatchup,
  team?: string,
  viewer?: string,
) {
  if (m.status !== "open") return m.status;
  if (kickoffClosed(m)) return "locked";
  if (viewer && m.picks[viewer]) return "saved";
  if (plays(team, m.awayTeam, m.homeTeam)) return "own";
  return "open";
}

export function discordThread(
  guild?: string,
  thread?: string,
  message?: string,
) {
  const valid = (s?: string) => s && /^[1-9]\d{15,20}$/.test(s);
  if (!valid(guild) || !valid(thread) || guild === "1584385921405554800")
    return null;
  return (
    "https://discord.com/channels/" +
    guild +
    "/" +
    thread +
    (valid(message) ? "/" + message : "")
  );
}

export function rosterCheck(players: readonly { team?: string | null }[]) {
  const teams = new Set(
    players.map((p) => teamKey(p.team ?? "")).filter(Boolean),
  );
  return (school: string) => teams.has(teamKey(school));
}

export function activeRoster(room: SeasonData) {
  return rosterCheck(
    room.players.filter((p) => !cpuAt(room, p.team, room.currentWeek)),
  );
}
export function schedule(
  room: SeasonData,
  games: WeekGame[],
  team?: string,
  viewer?: string,
) {
  const matches = (room.genesisPicks?.matchups ?? []).filter(
    (m) => thisWeek(room, m) && !cpuMatch(room, m) && m.status !== "voided",
  );
  const key = (a: string, h: string) =>
    [teamKey(a), teamKey(h)].sort().join("|");
  const assigned = activeRoster(room);
  const rows = new Map<
    string,
    WeekGame & { pvp: boolean; match?: GenesisPickMatchup }
  >();
  for (const g of games)
    rows.set(key(g.away, g.home), {
      ...g,
      pvp: assigned(g.away) && assigned(g.home),
    });
  for (const m of matches) {
    const away = m.awayTeam,
      home = m.homeTeam,
      id = key(away, home);
    const game = rows.get(id);
    const final =
      m.ruling && m.status === "locked" ? null : m.status === "settled" &&
      m.finalAwayScore != null &&
      m.finalHomeScore != null
        ? m.finalAwayScore + "–" + m.finalHomeScore
        : game?.final && teamKey(game.away) !== teamKey(away)
          ? game.final.split("–").reverse().join("–")
          : (game?.final ?? null);
    rows.set(id, { away, home, match: m, final, pvp: true });
  }
  const rank = (g: {
    match?: GenesisPickMatchup;
    final: string | null;
    pvp: boolean;
  }) =>
    g.final
      ? 5
      : g.match && gameStatus(g.match, team, viewer) === "open"
        ? 0
        : g.match?.isGameOfWeek
          ? 1
          : g.match
            ? 2
            : g.pvp
              ? 3
              : 4;
  return [...rows.values()].sort((a, b) => rank(a) - rank(b));
}
