import type { RecruitingClassesResponse } from "cfb27-dynasty";
import { teamKey, weekNumber } from "./dynasty";

export type ClassPlace = { name: string; rank: number; change: number | null; mix?:number[] };
export type ClassTable = {
  week: number;
  rows: ClassPlace[];
  allRows?: ClassPlace[];
};
export function classTables(
  latest: RecruitingClassesResponse,
  history: RecruitingClassesResponse[],
  roster: (week: number, name: string) => string | undefined,
) {
  const year = latest.period.season;
  const current = weekNumber(latest.period.season_text, year);
  if (current === null) return [];
  const weeks = new Map<number, RecruitingClassesResponse>();
  for (const snapshot of [latest, ...history]) {
    if (
      snapshot.league_id !== latest.league_id ||
      snapshot.data_version !== latest.data_version ||
      snapshot.period?.season !== year
    )
      continue;
    const n = weekNumber(snapshot.period.season_text, year);
    if (n === null || n > current || weeks.has(n)) continue;
    weeks.set(n, snapshot);
  }
  const tables: ClassTable[] = [];
  for (const [week, snapshot] of weeks) {
    const previous = weeks.get(week - 1);
    const seen = new Set<string>();
    const rows: ClassPlace[] = [];
    for (const t of snapshot.data) {
      const name = roster(week, t.name);
      if (!name || seen.has(name) || !Number.isInteger(t.rank) || t.rank < 1)
        continue;
      seen.add(name);
      const matches = previous?.data.filter(
        (p) =>
          p.team_key === t.team_key &&
          teamKey(p.name) === teamKey(t.name) &&
          p.class_year === t.class_year,
      );
      const before = matches?.length === 1 ? matches[0].rank : 0;
      rows.push({
        name,
        rank: t.rank,
        mix:t.commits?[t.commits.five_star,t.commits.four_star,t.commits.three_star]:undefined,
        change:
          week > 0 && Number.isInteger(before) && before > 0
            ? before - t.rank
            : null,
      });
    }
    rows.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
    if (rows.length)
      tables.push({ week, rows: rows.slice(0, 10), allRows: rows });
  }
  return tables.sort((a, b) => b.week - a.week);
}
export function classRankLabel({ rank, change }: ClassPlace) {
  return (
    "#" +
    rank +
    " (" +
    (change === null ? "—" : (change > 0 ? "+" : "") + change) +
    ")"
  );
}
export function classLines(table: ClassTable) {
  return table.rows.map(
    (r) =>
      r.name
        .replace(/[\r\n<>@_*~|\x60]/g, " ")
        .trim()
        .slice(0, 60) +
      " " +
      classRankLabel(r),
  );
}
