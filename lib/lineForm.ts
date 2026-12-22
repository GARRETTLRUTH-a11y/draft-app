import { accepted, pendingRuling } from "./rulings";
import { previousCoach } from "./coachAt";
import { cpuAt } from "./autopilot";
import { teamKey, weekNumber } from "./dynasty";
import type { readSnapshot } from "./readDynasty";
import type { SeasonData } from "./season";

export type LineSnapshot = Awaited<ReturnType<typeof readSnapshot>>;
type Result = {
  year: number;
  week: number | null;
  a: string;
  b: string;
  scoreA: number;
  scoreB: number;
  coachA?: string;
  coachB?: string;
  kind: "pvp" | "cpu";
  venue?: boolean;
};
type Game = {
  a: string;
  b: string;
  margin: number;
  weight: number;
  year: number;
  week: number | null;
  actual: number;
};
const cap = (x: number, n: number) => Math.max(-n, Math.min(x, n));
const name = (s = "") => s.trim().toLowerCase().replace(/\s+/g, " ");
const pair = (a: string, b: string) =>
  [teamKey(a), teamKey(b)].sort().join("|");
const fixture = (r: Result) => [r.year, r.week, pair(r.a, r.b)].join("/");
const valid = (a: number, b: number) =>
  [a, b].every((n) => Number.isInteger(n) && n >= 0 && n <= 255) && a !== b;

// Only earlier weeks are eligible. A result can appear in the EA schedule,
// the settled book and multiple Discord recaps. Resolve it once per fixture.
export function lineEvidence(
  room: SeasonData,
  snap?: LineSnapshot,
  before = room.currentWeek - 1,
) {
  const year = room.seasonYear;
  const owners = new Map<string, string>();
  for (const p of room.players) {
    const k = teamKey(p.team);
    if (k) owners.set(k, owners.has(k) ? "" : name(p.name));
  }
  const owner = (team: string) => owners.get(teamKey(team)) || "";
  const rows = new Map<string, Result>(),
    blocked = new Set<string>(),
    neutral = new Set<string>();
  const voidPairs = new Set<string>();
  const markets = room.genesisPicks?.matchups ?? [];
  const ruled = new Set<string>(),
    reduced = new Set<string>();
  for (const m of markets) {
    const w =
      m.seasonWeek != null
        ? m.seasonWeek - 1
        : weekNumber(m.stage || "", m.seasonYear);
    const teams = pair(m.awayTeam, m.homeTeam),
      id = [m.seasonYear, w, teams].join("/");
    if (accepted(m)) {
      ruled.add(id);
      if (m.ruling?.kind === "accept") reduced.add(id);
    }
    if ((m.status === "voided" || pendingRuling(m)) && !m.cpuOnly) {
      blocked.add(id);
      if (w === null) voidPairs.add(m.seasonYear + "/" + teams);
    }
    if (m.neutral) neutral.add(id);
  }
  const eligible = (r: Result) =>
    Number.isInteger(r.year) &&
    r.year >= 2026 &&
    (r.year < year ||
      (r.year === year && r.week !== null && r.week < before)) &&
    !blocked.has(fixture(r)) &&
    !voidPairs.has(r.year + "/" + pair(r.a, r.b)) &&
    teamKey(r.a) !== teamKey(r.b) &&
    valid(r.scoreA, r.scoreB);
  const put = (r: Result) => {
    if (!eligible(r)) return;
    const id = fixture(r),
      old = rows.get(id);
    if (old) {
      const same = teamKey(r.a) === teamKey(old.a);
      if (
        r.scoreA !== (same ? old.scoreA : old.scoreB) ||
        r.scoreB !== (same ? old.scoreB : old.scoreA)
      ) {
        blocked.add(id);
        rows.delete(id);
      }
    } else rows.set(id, r);
  };
  const api = new Set<string>();
  if (
    snap &&
    snap.league.data.current_period?.season === year &&
    snap.schedule.season === year &&
    [snap.schedule, snap.members].every(
      (s) =>
        s.league_id === snap.league.league_id &&
        s.data_version === snap.league.data_version,
    )
  ) {
    const last = weekNumber(snap.league.data.season_text, year);
    for (const g of snap.schedule.data) {
      const week = weekNumber(g.displayed_week, year);
      if (
        g.season !== year ||
        week === null ||
        last === null ||
        week >= last ||
        week >= before ||
        g.kind === "cpu_vs_cpu"
      )
        continue;
      const r: Result = {
        year,
        week,
        a: g.away.team,
        b: g.home.team,
        scoreA: g.away.score,
        scoreB: g.home.score,
        kind: g.kind === "user_vs_user" ? "pvp" : "cpu",
      };
      const id = fixture(r);
      if (ruled.has(id)) continue;
      api.add(id);
      const human = (side: typeof g.away) => {
        const previous = previousCoach(room, side.team, year, week);
        if (previous !== undefined)
          return (
            !!previous &&
            side.user_id >= 0 &&
            name(side.user_name) !== "pc-sync-01"
          );
        const ms = snap.members.data.filter(
          (m) => m.team_key === side.team_key && m.user_id >= 0,
        );
        return (
          ms.length === 1 &&
          ms[0].user_id === side.user_id &&
          name(ms[0].user_name) !== "pc-sync-01" &&
          teamKey(ms[0].team_name) === teamKey(side.team) &&
          !!owner(side.team)
        );
      };
      const cpu = (s: typeof g.away) =>
        s.user_id === -1 &&
        (!owner(s.team) ||
          previousCoach(room, s.team, year, week) === null ||
          cpuAt(room, s.team, week + 1));
      if (
        g.played !== true ||
        g.home.team_key === g.away.team_key ||
        !valid(r.scoreA, r.scoreB) ||
        !(g.kind === "user_vs_user"
          ? human(g.away) && human(g.home) && g.away.user_id !== g.home.user_id
          : g.kind === "user_vs_cpu" &&
            ((human(g.away) && cpu(g.home)) || (human(g.home) && cpu(g.away))))
      ) {
        blocked.add(id);
        rows.delete(id);
        continue;
      }
      put({ ...r, venue: !neutral.has(id) && !g.bowl_name });
    }
  }
  const settled = new Set<string>();
  for (const m of markets) {
    if (
      m.status !== "settled" ||
      (m.seasonYear !== year && !accepted(m)) ||
      m.cpuOnly
    )
      continue;
    const week =
      m.seasonWeek != null
        ? m.seasonWeek - 1
        : weekNumber(m.stage || "", m.seasonYear);
    const r: Result = {
      year: m.seasonYear,
      ...(m.seasonYear !== year
        ? (() => {
            const original = room.genesisHistory?.games.find(
              (g) => g.id === m.sourceGameId && g.seasonYear === m.seasonYear,
            );
            return original && teamKey(original.teamA) === teamKey(m.awayTeam)
              ? { coachA: original.playerA, coachB: original.playerB }
              : {};
          })()
        : {}),
      week,
      a: m.awayTeam,
      b: m.homeTeam,
      scoreA: m.finalAwayScore!,
      scoreB: m.finalHomeScore!,
      kind: "pvp",
      venue: !m.neutral,
    };
    if (!api.has(fixture(r)) && eligible(r)) {
      put(r);
      settled.add(fixture(r));
    }
  }
  for (const g of room.genesisHistory?.games ?? []) {
    if (!g.seasonYear || g.gameType === "unknown" || !g.teamA || !g.teamB)
      continue;
    const r: Result = {
      year: g.seasonYear,
      week: weekNumber(g.stage || "", g.seasonYear),
      a: g.teamA,
      b: g.teamB,
      scoreA: g.scoreA,
      scoreB: g.scoreB,
      kind: g.gameType,
      coachA: g.playerA,
      coachB: g.playerB,
    };
    if (
      r.week === null &&
      (markets.some(
        (m) =>
          m.status === "voided" &&
          m.seasonYear === r.year &&
          pair(m.awayTeam, m.homeTeam) === pair(r.a, r.b),
      ) ||
        room.genesisHistory?.games.some(
          (other) =>
            other.seasonYear === r.year &&
            pair(other.teamA, other.teamB) === pair(r.a, r.b) &&
            weekNumber(other.stage || "", r.year) !== null,
        ))
    )
      continue;
    if (!api.has(fixture(r)) && !settled.has(fixture(r))) put(r);
  }
  const games: Game[] = [],
    penalties = new Map<string, number>();
  for (const r of rows.values()) {
    const age = year - r.year;
    const coach = (team: string, provided?: string) => {
      if (!age && r.week !== null && cpuAt(room, team, r.week + 1)) return "";
      const prior =
        r.week === null ? undefined : previousCoach(room, team, r.year, r.week);
      if (prior !== undefined) return prior ? name(prior) : "";
      const id = name(provided);
      if (
        /^(?:cpu[*]?|unknown|n\/?a|none|null|pc-sync-01|user|vacant|\d{12,})$|[<>@]/i.test(
          id,
        )
      )
        return "";
      // Never transfer a prior season's school record to a new coach.
      return id || (!age ? owner(team) : "");
    };
    const a = coach(r.a, r.coachA),
      b = coach(r.b, r.coachB);
    const weight =
      (reduced.has(fixture(r)) ? 0.5 : 1) *
      Math.pow(0.6, age) *
      (age || r.week === null
        ? 1
        : Math.pow(0.96, Math.max(0, before - r.week - 1)));
    const diff = r.scoreA - r.scoreB;
    if (r.kind === "pvp" && a && b && a !== b) {
      // Normalize known home games, then bound the reward for running up a score.
      const margin = cap(diff + (r.venue ? 1 : 0), 21);
      games.push({
        a,
        b,
        year: r.year,
        week: r.week,
        actual: diff,
        margin: 0.85 * margin + 2 * Math.sign(diff),
        weight,
      });
    } else if (
      (r.kind === "cpu" ||
        (!age &&
          r.week !== null &&
          (cpuAt(room, r.a, r.week + 1) || cpuAt(room, r.b, r.week + 1)))) &&
      !!a !== !!b
    ) {
      const loser = diff < 0 ? a : b;
      if (loser)
        penalties.set(
          loser,
          Math.min(1.5, (penalties.get(loser) || 0) + 0.5 * weight),
        );
    }
  }
  return { games, penalties };
}

// Ridge fit of margin = coach A strength - coach B strength. Two games
// against league average at zero margin keep small/disconnected samples stable.
export function coachForm(
  data: ReturnType<typeof lineEvidence>,
  away: string,
  home: string,
) {
  const a = name(away),
    b = name(home);
  const rows = new Map<string, { opp: string; value: number; w: number }[]>();
  for (const g of data.games) {
    for (const [coach, opp, value] of [
      [g.a, g.b, g.margin],
      [g.b, g.a, -g.margin],
    ] as const) {
      if (!rows.has(coach)) rows.set(coach, []);
      rows.get(coach)!.push({ opp, value, w: g.weight });
    }
  }
  const strength = new Map<string, number>();
  const coaches = [...rows.keys()].sort();
  for (let i = 0; i < 60; i++) {
    let change = 0;
    for (const coach of coaches) {
      let total = 0,
        w = 2;
      for (const g of rows.get(coach)!) {
        total += g.w * (g.value + (strength.get(g.opp) || 0));
        w += g.w;
      }
      const next = total / w;
      change = Math.max(change, Math.abs(next - (strength.get(coach) || 0)));
      strength.set(coach, next);
    }
    if (change < 1e-8) break;
  }
  const gap = (strength.get(a) || 0) - (strength.get(b) || 0);
  const byOpponent = (coach: string) => {
    const result = new Map<string, { sum: number; w: number }>();
    for (const g of rows.get(coach) ?? []) {
      const t = result.get(g.opp) ?? { sum: 0, w: 0 };
      t.sum += g.value * g.w;
      t.w += g.w;
      result.set(g.opp, t);
    }
    return result;
  };
  const left = byOpponent(a),
    right = byOpponent(b);
  let common = 0,
    n = 0,
    weight = 0;
  for (const [opp, l] of left) {
    const r = right.get(opp);
    if (!r) continue;
    const w = Math.min(l.w, r.w, 1);
    common += (l.sum / l.w - r.sum / r.w) * w;
    weight += w;
    n++;
  }
  // Blend residuals only. Direct and shared games already contributed to the fit.
  const shared = cap((0.25 * (common - weight * gap)) / (2 + weight), 3);
  const h = left.get(b);
  const direct = h ? cap((0.35 * (h.sum - h.w * gap)) / (2 + h.w), 4) : 0;
  const counts = [rows.get(a)?.length ?? 0, rows.get(b)?.length ?? 0];
  const meetings = rows.get(a)?.filter((g) => g.opp === b).length ?? 0;
  return {
    gap,
    shared,
    direct,
    common: n,
    meetings,
    counts,
    used: counts[0] + counts[1] - meetings,
    cpu: (data.penalties.get(b) || 0) - (data.penalties.get(a) || 0),
  };
}
