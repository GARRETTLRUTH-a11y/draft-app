import { cpuMatch } from "./autopilot";
import { teamKey, weekNumber } from "./dynasty";
import type { SeasonData, GenesisPickMatchup as Game } from "./season";

export function lineWeek(g: Game) {
  if (g.seasonWeek != null) return g.seasonWeek - 1;
  if (g.stage?.trim()) return weekNumber(g.stage, g.seasonYear);
  return weekNumber(
    g.threadName?.match(/\((Week \d+),/i)?.[1] || "",
    g.seasonYear,
  );
}
const price = (x: unknown): x is number =>
  typeof x === "number" && Number.isInteger(2 * x) && Math.abs(x) <= 100;
export function scored(g: Game) {
  return (
    g.status === "settled" &&
    [g.finalAwayScore, g.finalHomeScore].every(
      (n) => Number.isInteger(n) && n! >= 0 && n! <= 255,
    ) &&
    g.finalAwayScore !== g.finalHomeScore
  );
}
type Row = {
  week: number;
  away: string;
  home: string;
  a: number;
  h: number;
  posted: number;
  model: number | null;
};
type Trend = {
  school: string;
  wins: number;
  losses: number;
  pushes: number;
  sample: number;
  net: number;
};
function summarize(games: Row[], pending: number, excluded: number) {
  const schools = new Map<string, Trend>();
  let favorites = 0,
    dogs = 0,
    push = 0,
    even = 0,
    straight = 0,
    miss = 0,
    bookMiss = 0,
    pairedMiss = 0,
    within = 0,
    sample = 0,
    right = 0,
    calls = 0;
  const rows = games.map((g) => {
    const margin = g.a - g.h;
    // Signed handicaps are from the away side. A positive residual is
    // the number of points by which the away team beat that expectation.
    const ats = margin + g.posted;
    const residual = g.model === null ? null : margin + g.model;
    const cover = ats === 0 ? "Push" : ats > 0 ? g.away : g.home;
    if (!g.posted) even++;
    else {
      if (margin * g.posted < 0) straight++;
      if (!ats) push++;
      else if (ats * g.posted < 0) favorites++;
      else dogs++;
    }
    bookMiss += Math.abs(ats);
    if (residual !== null) {
      sample++;
      miss += Math.abs(residual);
      pairedMiss += Math.abs(ats);
      if (Math.abs(residual) <= 3) within++;
      if (g.model) {
        calls++;
        if (margin * g.model < 0) right++;
      }
    }
    for (const [school, sign] of [
      [g.away, 1],
      [g.home, -1],
    ] as const) {
      const k = teamKey(school);
      const t = schools.get(k) ?? {
        school,
        wins: 0,
        losses: 0,
        pushes: 0,
        sample: 0,
        net: 0,
      };
      if (!ats) t.pushes++;
      else if (ats * sign > 0) t.wins++;
      else t.losses++;
      if (residual !== null) {
        t.sample++;
        t.net += sign * residual;
      }
      schools.set(k, t);
    }
    return { ...g, cover, miss: residual === null ? null : Math.abs(residual) };
  });
  const trends = Array.from(schools.values(), (t) => ({
    ...t,
    delta: t.sample ? t.net / t.sample : null,
  })).sort(
    (a, b) =>
      (b.delta ?? -Infinity) - (a.delta ?? -Infinity) ||
      a.school.localeCompare(b.school),
  );
  return {
    rows,
    trends,
    pending,
    excluded,
    favorites,
    dogs,
    push,
    even,
    straight,
    sample,
    within,
    right,
    calls,
    error: sample ? miss / sample : null,
    approvedError: sample ? pairedMiss / sample : null,
    allPosted: rows.length ? bookMiss / rows.length : null,
  };
}

// Rebuild from immutable opening quotes and the official ledger, never today's
// ratings. A correction or void therefore replaces the old result on every view.
export function modelReport(room: SeasonData) {
  const current = room.currentWeek - 1;
  const last = Math.min(15, current);
  const weeks = Array.from({ length: Math.max(0, last + 1) }, (_, week) => ({
    week,
    rows: [] as Row[],
    pending: 0,
    excluded: 0,
  }));
  const groups = new Map<string, Game[]>();
  for (const m of room.genesisPicks?.matchups ?? []) {
    if (m.seasonYear !== room.seasonYear) continue;
    const w = lineWeek(m);
    if (w === null || !weeks[w]) continue;
    if (m.status === "voided" || m.cpuOnly || cpuMatch(room, m)) {
      weeks[w].excluded++;
      continue;
    }
    const key = [w, ...[teamKey(m.awayTeam), teamKey(m.homeTeam)].sort()].join(
      "/",
    );
    const group = groups.get(key) ?? [];
    group.push(m);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    const m = group[0],
      week = lineWeek(m)!,
      bucket = weeks[week];
    if (
      group.length !== 1 ||
      !teamKey(m.awayTeam) ||
      !teamKey(m.homeTeam) ||
      teamKey(m.awayTeam) === teamKey(m.homeTeam) ||
      !price(m.awayLine)
    ) {
      bucket.excluded++;
      continue;
    }
    if (!scored(m)) {
      bucket.pending++;
      continue;
    }
    bucket.rows.push({
      week,
      away: m.awayTeam,
      home: m.homeTeam,
      a: m.finalAwayScore!,
      h: m.finalHomeScore!,
      posted: m.awayLine,
      model: price(m.modelAwayLine) ? m.modelAwayLine : null,
    });
  }
  return {
    year: room.seasonYear,
    current,
    weeks: weeks.map((w) => ({
      week: w.week,
      ...summarize(w.rows, w.pending, w.excluded),
    })),
    season: summarize(
      weeks.flatMap((w) => w.rows),
      weeks.reduce((s, w) => s + w.pending, 0),
      weeks.reduce((s, w) => s + w.excluded, 0),
    ),
  };
}
export type ModelReport = ReturnType<typeof modelReport>;
export function reportSummary(r: ModelReport["season"]) {
  if (!r.rows.length) return [];
  return [
    "Favorites " +
      r.favorites +
      "–" +
      r.dogs +
      "–" +
      r.push +
      " ATS" +
      (r.even ? " · " + r.even + " pick’em" : ""),
    ...(r.sample
      ? [
          "Avg. miss · model " +
            r.error!.toFixed(1) +
            " pts / posted " +
            r.approvedError!.toFixed(1) +
            " pts (" +
            r.sample +
            " games)",
        ]
      : []),
    ...(r.pending ? [r.pending + " still pending"] : []),
  ];
}
