import type {
  LeagueResponse,
  MembersResponse,
  ScheduleResponse,
  Period,
} from "cfb27-dynasty";
import { ReviewError, teamKey, weekNumber } from "./dynasty";

// The API may label the current period with Game.week (1-based) while
// displayed_week starts at Week 0. Calendar years and period IDs are unrelated
// to that numbering. Resolve it once before comparing RTA, picks or reports.
export function seasonCalendar(
  league: LeagueResponse,
  members: MembersResponse,
  schedule: ScheduleResponse,
) {
  const period = league.data.current_period;
  const year = period?.season;
  const raw = year ? weekNumber(league.data.season_text, year) : null;
  const unchanged = {
    league,
    members,
    label: (s: string) => s,
    period: (p: Period) => p,
  };
  if (!period || !year || raw === null || raw > 16) return unchanged;
  if (
    [members, schedule].some(
      (r) =>
        r.league_id !== league.league_id ||
        r.data_version !== league.data_version,
    ) ||
    schedule.season !== year ||
    members.period?.id !== period.id ||
    members.period.season !== year ||
    [period, members.period].some(
      (p) => weekNumber(p.season_text, year) !== raw,
    )
  )
    throw new ReviewError("The snapshot changed during sync. Check again.");
  const labels = new Map<number, number>();
  const weeks = new Map<number, Map<number, Set<string>>>();
  for (const game of schedule.data) {
    if (game.season !== year) continue;
    const w = weekNumber(game.displayed_week, year);
    if (w === null || w > 15 || !Number.isInteger(game.week)) continue;
    if (labels.has(game.week) && labels.get(game.week) !== w) {
      // A partially populated provider may leave every raw key at zero.
      if (game.week === 0) continue;
      throw new ReviewError(
        "Conflicting schedule week labels. Refresh Dynasty.",
      );
    }
    labels.set(game.week, w);
    if (w !== raw && w !== raw - 1) continue;
    const week = weeks.get(w) ?? new Map<number, Set<string>>();
    for (const [side, other] of [
      [game.home, game.away],
      [game.away, game.home],
    ]) {
      const names = week.get(side.team_key) ?? new Set<string>();
      names.add(teamKey(other.team));
      week.set(side.team_key, names);
    }
    weeks.set(w, week);
  }
  const shown = labels.get(raw);
  if (shown === undefined || shown === raw || raw === 0) return unchanged;
  if (shown !== raw - 1 || [...labels].some(([key, w]) => key !== w + 1))
    throw new ReviewError("Unclear schedule week. Review the in-game slate.");
  // Check independent team matchups as well. If the provider starts returning
  // the actual display label, don't move an already correct period back again.
  const support = (w: number) => {
    const teams = new Set<number>();
    for (const m of members.data) {
      if (
        m.user_id < 0 ||
        !m.opponent ||
        m.user_name.toLowerCase() === "pc-sync-01"
      )
        continue;
      const opponent = teamKey(
        m.opponent.replace(/^\s*(?:(?:at|vs\.?)\s+|@\s*)?(?:#\d+\s*)?/i, ""),
      );
      if (opponent && weeks.get(w)?.get(m.team_key)?.has(opponent))
        teams.add(m.team_key);
    }
    return teams.size;
  };
  const indexed = support(shown),
    direct = support(raw);
  if (direct >= 2 && !indexed) return unchanged;
  if ((direct && indexed) || direct === 1 || (labels.size < 2 && indexed < 2))
    throw new ReviewError(
      "Member opponents and schedule weeks need review. Refresh Dynasty.",
    );
  const label = (s: string) => {
    const key = weekNumber(s, year);
    const display = key === null ? undefined : labels.get(key);
    return display === undefined ? s : "Week " + display;
  };
  const normalize = (p: Period) =>
    p.season === year ? { ...p, season_text: label(p.season_text) } : p;
  return {
    league: {
      ...league,
      data: {
        ...league.data,
        season_text: label(league.data.season_text),
        current_period: normalize(period),
      },
    },
    members: { ...members, period: normalize(members.period) },
    label,
    period: normalize,
  };
}
