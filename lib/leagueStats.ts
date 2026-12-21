import type {
  TeamStatsResponse,
  PlayerStatsResponse,
  HeismanWatchResponse,
  LeagueResponse,
} from "cfb27-dynasty";
import { teamKey } from "./dynasty";
import type { School } from "./teamDashboard";

export const playerMetrics = {
  passYards: "Passing yards",
  passTD: "Passing TDs",
  rushYards: "Rushing yards",
  rushTD: "Rushing TDs",
  receivingYards: "Receiving yards",
  receiveReceptions: "Receptions",
  receiveTouchdowns: "Receiving TDs",
  defenseTotalTackles: "Tackles",
  defenseTacklesForLoss: "Tackles for loss",
  defenseSacks: "Sacks",
  defenseInterceptions: "Interceptions",
  defenseFumbleForced: "Forced fumbles",
  blockPancakes: "Pancake blocks",
  kickFieldGoalsMade: "Field goals",
  kickReturnYards: "Kick return yards",
  puntReturnYards: "Punt return yards",
};
export const teamMetrics = {
  OffPointsPerGame: "Points / game",
  DefPointsPerGame: "Points allowed / game",
  OffYardsPerGame: "Total yards / game",
  DefYardsPerGame: "Yards allowed / game",
  OffPassYardsPerGame: "Passing yards / game",
  OffRushYardsPerGame: "Rushing yards / game",
  OffYardsPerPlay: "Yards / play",
  TurnoverDiff: "Turnover margin",
  DefSacks: "Sacks",
  DefInterceptions: "Interceptions",
  OffSacksAllowed: "Sacks allowed",
  ThirdDownPercentage: "Third down %",
  RedZoneOffPercentage: "Red zone %",
  NumPenalties: "Penalties",
};
export type StatRow = {
  name: string;
  school: string;
  position: string;
  stats: Record<string, number>;
};
export function leaders(rows: StatRow[], metric: string, school = "") {
  const lower = [
    "DefPointsPerGame",
    "DefYardsPerGame",
    "OffSacksAllowed",
    "NumPenalties",
  ].includes(metric);
  return rows
    .filter(
      (r) =>
        (!school || r.school === school) && Number.isFinite(r.stats[metric]),
    )
    .sort(
      (a, b) =>
        (lower ? 1 : -1) * (a.stats[metric] - b.stats[metric]) ||
        a.name.localeCompare(b.name),
    );
}
export function leagueStats(
  league: LeagueResponse,
  schools: School[],
  teams: TeamStatsResponse | null,
  players: PlayerStatsResponse | null,
  watch: HeismanWatchResponse | null,
) {
  const valid = (
    d: TeamStatsResponse | PlayerStatsResponse | HeismanWatchResponse | null,
  ) =>
    d &&
    d.league_id === league.league_id &&
    d.data_version === league.data_version &&
    d.period?.season === league.data.current_period?.season &&
    d.period?.id === league.data.current_period?.id;
  const names = new Map(schools.map((t) => [teamKey(t.name), t.name]));
  const ids = new Map<number, string>();
  const teamRows: StatRow[] = [],
    playerRows: StatRow[] = [];
  const values = (
    stats: Record<string, number>,
    fields: Record<string, string>,
    positive = false,
  ) =>
    Object.fromEntries(
      Object.keys(fields)
        .filter(
          (k) => Number.isFinite(stats?.[k]) && (!positive || stats[k] > 0),
        )
        .map((k) => [k, stats[k]]),
    );
  if (teams && valid(teams))
    for (const t of teams.data) {
      const school = names.get(teamKey(t.name));
      if (!school) continue;
      ids.set(t.team_key, school);
      if (t.games_played > 0 || t.stats?.GamesPlayed > 0)
        teamRows.push({
          name: school,
          school,
          position: t.record,
          stats: values(t.stats, teamMetrics),
        });
    }
  if (players && valid(players))
    for (const p of players.data) {
      const school = ids.get(p.team_key);
      if (!school) continue;
      const stats = values(p.stats, playerMetrics, true);
      if (Object.keys(stats).length)
        playerRows.push({
          name: p.name || [p.first_name, p.last_name].join(" "),
          school,
          position: p.position,
          stats,
        });
    }
  const heisman =
    watch && valid(watch)
      ? watch.data
          .map((p) => ({
            rank: p.rank,
            name: p.name,
            school: names.get(teamKey(p.team_name)) || p.team_name,
            position: p.position,
            line: p.stat_line,
            change: p.new ? null : p.movement,
          }))
          .sort((a, b) => a.rank - b.rank)
      : [];
  return {
    teams: teamRows,
    players: playerRows,
    heisman,
    schools: schools.map((t) => t.name),
    season: league.data.current_period!.season,
    week: league.data.season_text,
    syncedAt: league.data.last_sync_at,
  };
}
export type LeagueStats = ReturnType<typeof leagueStats>;
