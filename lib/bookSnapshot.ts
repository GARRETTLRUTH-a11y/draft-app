import { officialScore, pendingRuling } from "./rulings";
import { cpuAt } from "./autopilot";
import { buildGenesisLine } from "./genesisLines";
import { signedAwayLine } from "./genesisPicks";
import { teamKey, weekNumber } from "./dynasty";
import type { readSnapshot } from "./readDynasty";
import type { SeasonData } from "./season";
import { buildTeams } from "./teamDashboard";
import {
  prices,
  validFinal,
  type Team,
  type Event,
  type Book,
} from "./sportsbook";

export function buildBook(
  room: SeasonData,
  snap: Awaited<ReturnType<typeof readSnapshot>>,
  league: number,
  now = Date.now(),
): Book {
  const { teams, season, week, fresh, syncedAt, version } = buildTeams(
    room,
    snap,
    league,
    now,
  );
  const mapped = new Map<number, Team>();
  for (const t of teams) {
    const standing = snap.standings!.data.find(
      (s) => teamKey(s.name) === teamKey(t.name),
    )!;
    const { name, record, rank, overall, offense, defense } = t;
    mapped.set(standing.team_key, {
      name,
      record,
      rank,
      overall,
      offense,
      defense,
      wins: standing.wins,
      losses: standing.losses,
    });
  }
  const ratedRoom = {
    ...room,
    players: room.players.map((p) => {
      const t = teams.find((t) => teamKey(t.name) === teamKey(p.team));
      return t
        ? {
            ...p,
            overallRating: t.overall,
            offenseRating: t.offense,
            defenseRating: t.defense,
          }
        : p;
    }),
  };
  const events = new Map<string, Event>();
  for (const game of snap.schedule.data) {
    const w = weekNumber(game.displayed_week, season);
    if (
      game.season !== season ||
      game.kind !== "user_vs_user" ||
      w === null ||
      cpuAt(room, game.away.team, w + 1) ||
      cpuAt(room, game.home.team, w + 1) ||
      w > 15 ||
      week === null ||
      w > week
    )
      continue;
    const a = mapped.get(game.away.team_key),
      h = mapped.get(game.home.team_key);
    if (
      !a ||
      !h ||
      a === h ||
      teamKey(a.name) !== teamKey(game.away.team) ||
      teamKey(h.name) !== teamKey(game.home.team)
    )
      continue;
    const id = [season, w, game.away.team_key, game.home.team_key].join("-");
    const matches = (room.genesisPicks?.matchups || []).filter(
      (m) =>
        m.seasonYear === season &&
        (m.seasonWeek === undefined
          ? weekNumber(m.stage || "", season) === w
          : m.seasonWeek === w + 1) &&
        [teamKey(m.awayTeam), teamKey(m.homeTeam)].sort().join("|") ===
          [teamKey(a.name), teamKey(h.name)].sort().join("|"),
    );
    const linked = matches[0];
    const neutral = !!linked?.neutral;
    const raw = linked?.scheduledKickoffAt;
    const kickoff =
      raw && /(Z|[+-]\d\d:\d\d)$/i.test(raw) && Number.isFinite(Date.parse(raw))
        ? Date.parse(raw)
        : null;
    const approved = officialScore(linked, game.away.team);
    const score = approved ?? { away: game.away.score, home: game.home.score };
    const trusted = [game.away, game.home].every((side) => {
      const coaches = snap.members.data.filter(
        (m) =>
          m.team_key === side.team_key &&
          m.user_id >= 0 &&
          m.user_name.toLowerCase() !== "pc-sync-01",
      );
      return (
        coaches.length === 1 &&
        coaches[0].user_id === side.user_id &&
        teamKey(coaches[0].team_name) === teamKey(side.team)
      );
    });
    const rated = [a, h].every(
      (t) =>
        [t.wins, t.losses].every((n) => Number.isInteger(n) && n >= 0) &&
        [t.offense, t.defense, t.overall].every(
          (n) => Number.isInteger(n) && n > 0 && n <= 99,
        ),
    );
    const status: Event["status"] =
      matches.length > 1
        ? "review"
        : linked && pendingRuling(linked)
          ? "review"
          : approved
            ? "final"
            : linked?.status === "voided"
              ? "void"
              : typeof game.played !== "boolean" ||
                  !trusted ||
                  (!!raw && kickoff === null)
                ? "review"
                : game.played
                  ? validFinal(score)
                    ? "final"
                    : "review"
                  : w !== week || (linked && linked.status !== "open")
                    ? "locked"
                    : !rated
                      ? "review"
                      : "scheduled";
    const spread =
      status === "scheduled"
        ? linked && Number.isFinite(linked.awayLine)
          ? teamKey(linked.awayTeam) === teamKey(a.name)
            ? linked.awayLine
            : -linked.awayLine
          : signedAwayLine(
              buildGenesisLine(ratedRoom, a.name, h.name, neutral, snap, w),
            )
        : undefined;
    const candidate: Event = {
      id,
      week: w,
      away: a,
      home: h,
      neutral,
      kickoff,
      status,
      score: status === "final" ? score : null,
      line: status === "scheduled" ? prices(a, h, neutral, spread) : null,
    };
    const prev = events.get(id);
    events.set(
      id,
      prev && JSON.stringify(prev) !== JSON.stringify(candidate)
        ? { ...candidate, status: "review", score: null, line: null }
        : candidate,
    );
  }
  const list = [...events.values()];
  for (const e of list) {
    // Conflicting fixtures for the same school are never graded or priced.
    if (
      list.some(
        (g) =>
          g !== e &&
          g.week === e.week &&
          [g.home, g.away].some((t) => t === e.home || t === e.away),
      )
    ) {
      e.status = "review";
      e.line = null;
      e.score = null;
    }
  }
  return {
    season,
    week,
    version,
    checkedAt: now,
    syncedAt,
    fresh,
    schools: teams.map((t) => t.name),
    events: list.sort(
      (a, b) => b.week - a.week || a.away.name.localeCompare(b.away.name),
    ),
  };
}
export const bookKey = (league: number, id: string, season: number) =>
  ["genesis-book-preview-v2", league, id, season].join("-");
