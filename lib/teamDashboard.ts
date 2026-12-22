import { findRuling, officialScore, pendingRuling } from "./rulings";
import { cpuAt } from "./autopilot";
import type { Game, Standing } from "cfb27-dynasty";
import { ReviewError, teamKey, weekNumber } from "./dynasty";
import type { readSnapshot } from "./readDynasty";
import type { SeasonData } from "./season";

type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;

function describe(s: Standing) {
  return {
    name: s.name,
    nickname: s.nickname,
    rank: s.rank > 0 && s.rank <= 25 ? s.rank : null,
    record: s.record || [s.wins, s.losses].join("–"),
    conference: s.conference,
    conferenceRecord: s.conference_record,
    overall: s.overall,
    offense: s.offense,
    defense: s.defense,
  };
}

// The legacy room can be a week behind. Use one version of the EA season for
// the record, the current matchup and the scores, without projecting advances.
export function buildTeams(
  room: Pick<
    SeasonData,
    "seasonYear" | "players" | "cpuTerms" | "genesisPicks"
  >,
  snapshot: Snapshot,
  expected: number,
  now = Date.now(),
) {
  const { league, members, schedule, standings } = snapshot;
  const info = league.data;
  const period = info.current_period;
  const season = room.seasonYear;
  if (
    !standings ||
    !period ||
    !Number.isSafeInteger(expected) ||
    expected <= 0 ||
    info.league_id !== expected ||
    !Number.isInteger(league.data_version) ||
    [league, members, schedule, standings].some(
      (x) => x.league_id !== expected || x.data_version !== league.data_version,
    ) ||
    [period, members.period, standings.period].some(
      (p) => p?.id !== period.id || p.season !== season,
    ) ||
    schedule.season !== season
  )
    throw new ReviewError(
      "Team data is incomplete or changed during sync. Refresh after the next Dynasty sync.",
    );
  const week = weekNumber(period.season_text, season);
  const age = now - Date.parse(info.last_sync_at || "");
  const fresh =
    info.status === "active" &&
    /^(ok|success|succeeded|complete|completed|successful)$/i.test(
      info.last_sync_status,
    ) &&
    age >= -300000 &&
    age <= 86400000;
  const schools = room.players
    .map((p) => p.team?.trim())
    .filter((s): s is string => !!s)
    .sort();
  const names = new Map(schools.map((name) => [teamKey(name), name]));
  if (!schools.length || names.size !== schools.length || names.has(""))
    throw new ReviewError("Review school assignments in the Genesis room.");
  const all = new Map(standings.data.map((t) => [t.team_key, t]));
  if (all.size !== standings.data.length)
    throw new ReviewError(
      "Duplicate teams in the standings. Refresh after the next sync.",
    );
  const scheduleBySchool = new Map<number, Game[]>();
  for (const game of schedule.data) {
    if (game.season !== season) continue;
    for (const side of [game.away, game.home]) {
      const list = scheduleBySchool.get(side.team_key) ?? [];
      list.push(game);
      scheduleBySchool.set(side.team_key, list);
    }
  }
  const teams = schools.map((name) => {
    const matched = standings.data.filter(
      (s) => teamKey(s.name) === teamKey(name),
    );
    if (matched.length !== 1)
      throw new ReviewError(
        "Check the team match for " + name + " in Dynasty standings.",
      );
    const school = matched[0];
    const coaches = members.data.filter(
      (m) =>
        m.team_key === school.team_key &&
        teamKey(m.team_name) === teamKey(name) &&
        m.user_id >= 0 &&
        m.user_name.trim().toLowerCase() !== "pc-sync-01",
    );
    const ready =
      coaches.length === 1 && typeof coaches[0].ready_to_advance === "boolean"
        ? coaches[0].ready_to_advance
        : null;
    const seen = new Set<number>();
    let skipped = 0;
    const games = (scheduleBySchool.get(school.team_key) ?? [])
      .flatMap((g) => {
        const home = g.home.team_key === school.team_key;
        const [us, them] = home ? [g.home, g.away] : [g.away, g.home];
        const opponent = all.get(them.team_key);
        if (
          teamKey(us.team) !== teamKey(name) ||
          them.team_key === us.team_key ||
          !them.team ||
          (opponent && teamKey(opponent.name) !== teamKey(them.team)) ||
          typeof g.played !== "boolean"
        ) {
          skipped++;
          return [];
        }
        if (seen.has(g.key)) return [];
        seen.add(g.key);
        const number = weekNumber(g.displayed_week, season);
        const decision =
          number === null
            ? undefined
            : findRuling(room, season, number, us.team, them.team);
        const approved: { away: number; home: number } | undefined =
          officialScore(decision, us.team);
        const held: boolean = !!decision && pendingRuling(decision);
        const score = approved
          ? {
              won: approved.away > approved.home,
              us: approved.away,
              them: approved.home,
            }
          : !held &&
              g.played &&
              [us.score, them.score].every(
                (n) => Number.isInteger(n) && n >= 0,
              ) &&
              us.score !== them.score
            ? { won: us.score > them.score, us: us.score, them: them.score }
            : null;
        const other = names.get(teamKey(them.team));
        const stage = number === null ? g.week : number + 1;
        const autopilot = cpuAt(room, them.team, stage),
          ownCpu = cpuAt(room, name, stage);
        return [
          {
            id: g.key,
            week: number,
            order: g.week,
            label:
              number === null
                ? g.bowl_name || g.displayed_week
                : "Wk " + number,
            home,
            opponent: other || them.team,
            related: !!other,
            stats: opponent ? describe(opponent) : null,
            autopilot,
            ownCpu,
            kind: autopilot
              ? "CPU"
              : ownCpu && them.user_id >= 0
                ? "User"
                : g.kind === "user_vs_user"
                  ? "PvP"
                  : them.user_id === -1
                    ? "CPU"
                    : "User",
            played: !!approved || (!held && g.played),
            score,
          },
        ];
      })
      .sort((a, b) => a.order - b.order);
    const next = games.find(
      (g) =>
        !g.played &&
        (week === null ? g.week === null : (g.week ?? g.order) >= week),
    );
    return {
      ...describe(school),
      name,
      cpu: cpuAt(room, name, (week ?? 0) + 1),
      ready,
      games,
      nextId: next?.id ?? null,
      skipped,
    };
  });
  return {
    season,
    week,
    label: period.season_text,
    version: league.data_version,
    syncedAt: info.last_sync_at,
    fresh,
    teams,
  };
}
export type TeamDashboard = ReturnType<typeof buildTeams>;
export type School = TeamDashboard["teams"][number];
