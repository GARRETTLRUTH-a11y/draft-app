import type { connectDynasty } from "./readDynasty";
import { stability } from "./stability";
import type { SchoolGradesResponse, StandingsResponse } from "cfb27-dynasty";
import { weekNumber } from "./dynasty";
type Source = Awaited<ReturnType<typeof connectDynasty>>;

// Resolve the previous displayed week on the same calendar used for recruiting.
export async function previousStability(
  source: Source, current: SchoolGradesResponse | null,
) {
  if (!current) return null;
  const cal = await source.calendar(true);
  const year = current.period.season;
  const week = weekNumber(cal.label(current.period.season_text), year);
  if (week === null || week < 1 || current.period.id !== cal.league.data.current_period?.id)
    return null;
  const periods = await source.api.listPeriods();
  if (periods.league_id !== current.league_id || periods.data_version !== current.data_version)
    return null;
  const matches = periods.data.map(cal.period).filter(p =>
    p.season === year && weekNumber(p.season_text, year) === week - 1);
  if (matches.length !== 1) return null;
  const past = await source.api.listSchoolGrades({period: String(matches[0].id)});
  if (past.period.id !== matches[0].id || past.league_id !== current.league_id ||
      past.data_version !== current.data_version || past.period.season !== year ||
      weekNumber(cal.label(past.period.season_text), year) !== week - 1) return null;
  return past;
}

export async function readStability(source: Source) {
  const current = await source.api.listSchoolGrades().catch(() => null);
  return [current, await previousStability(source, current).catch(() => null)] as const;
}

export async function weeklyStability(source: Source, standings: StandingsResponse | null) {
  const [current, previous] = await readStability(source);
  return stability(current, standings, previous);
}
