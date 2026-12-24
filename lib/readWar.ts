import { rivalChange } from "./threeStars";
import { formatWeekLabel } from "./season";
import { type connectDynasty } from "./readDynasty";
import { teamKey, weekNumber } from "./dynasty";
import { cpuAt } from "./autopilot";
import { fit, type Grade } from "./scouting";
import {
  nationalBoard,
  blankNotes,
  target,
  type Notes,
  type WarData,
} from "./warRoom";
import { race, rosterNeeds, type Intel } from "./warIntel";
import type { SeasonData } from "./season";
import type { RecruitEvent } from "cfb27-dynasty";

type Source = Awaited<ReturnType<typeof connectDynasty>>;
type Calendar = Awaited<ReturnType<Source["calendar"]>>;
const baylor = (name?: string) => teamKey(name) === "baylor";

export function userTeams(room: SeasonData, cal: Calendar) {
  const active = new Set(
    (room.players ?? [])
      .filter((p) => p.team && !cpuAt(room, p.team, room.currentWeek))
      .map((p) => teamKey(p.team)),
  );
  return cal.members.data
    .filter(
      (m) =>
        m.user_id >= 0 &&
        active.has(teamKey(m.team_name)) &&
        !baylor(m.team_name) &&
        /^(off|none|0|false|disabled)?$/i.test(m.auto_pilot?.trim() ?? ""),
    )
    .map((m) => teamKey(m.team_name));
}
export function reopenings(
  events: RecruitEvent[],
  board: WarData,
  label: (x: string) => string,
) {
  const live = new Set(board.rows.map((p) => p.id));
  const seen = new Set<number>();
  const found: Intel["reopened"] = {};
  // Provider returns newest change first. A later commitment cancels an alert.
  for (const e of events) {
    const id = e.prospect_key;
    if (e.transfer || !live.has(id) || seen.has(id)) continue;
    seen.add(id);
    if (e.kind === "decommit")
      found[id] = {
        from: e.previous_school || "previous program",
        when: label(e.season_text),
        fresh: e.period_id === board.period,
      };
  }
  return found;
}
export async function readWar(
  source: Source,
  room: SeasonData,
  notes: Notes = blankNotes(),
  revision = 0,
): Promise<WarData> {
  const { api, league } = source;
  const year = room.seasonYear;
  const valid = (v: { league_id: number; data_version: number }) =>
    v.league_id === league.league_id && v.data_version === league.data_version;
  const [feed, cal] = await Promise.all([
    api.listRecruits({ type: "overall" }),
    source.calendar(false),
  ]);
  const rows = nationalBoard(league, feed, year, true);
  const current = cal.league.data.current_period!;
  const label = cal.label(feed.period.season_text);
  const weekIndex = weekNumber(label, year);
  const stale =
    current.id !== feed.period.id ||
    (weekIndex !== null
      ? weekIndex + 1 !== room.currentWeek
      : label.trim().toLowerCase() !==
        (room.periodLabel || formatWeekLabel(room.currentWeek))
          .trim()
          .toLowerCase());
  const d: WarData = {
    rows,
    year,
    week: room.currentWeek,
    period: feed.period.id,
    label,
    current: current.season_text,
    notes,
    revision,
    stale,
  };
  const intel: Intel = {
    users: [],
    depth: [],
    grades: {},
    reopened: {},
    previous: {},
    warnings: [],
    synced: league.data.last_sync_at ?? "",
  };
  d.intel = intel;
  if (stale) return d;
  d.signedResults = Object.fromEntries(
    feed.data
      .filter((p) => !p.transfer && p.signed && p.school && p.stars >= 3)
      .map((p) => [
        p.prospect_key,
        { name: p.name, school: p.school!.name, dev: p.dev_trait || "" },
      ]),
  );
  const verified = valid(cal.members) && cal.members.period?.id === current.id;
  if (verified) intel.users = userTeams(room, cal);
  else intel.warnings.push("User teams unavailable");
  const matches = verified
    ? cal.members.data.filter((m) => baylor(m.team_name) && m.user_id >= 0)
    : [];
  const team = matches.length === 1 ? matches[0].team_key : undefined;
  const opts = { period: String(feed.period.id) };
  async function prior() {
    if (weekIndex === null || weekIndex < 1) return null;
    const periods = await api.listPeriods();
    if (!valid(periods)) return null;
    const prev = periods.data.filter(
      (p) =>
        p.season === year &&
        weekNumber(cal.label(p.season_text), year) === weekIndex! - 1,
    );
    if (prev.length !== 1) return null;
    const b = await api.listRecruits({
      period: String(prev[0].id),
      type: "recruits",
      stars: "3,4,5",
      committed: false,
    });
    if (b.period.id !== prev[0].id || !valid(b)) return null;
    return nationalBoard(league, b, year, true);
  }
  const [roster, events, grades, styles, pro, previous] = await Promise.all([
    team != null
      ? api.listRosters({ season: year, team }).catch(() => null)
      : null,
    api
      .listRecruitCommits({ season: year, type: "recruits" })
      .catch(() => null),
    api.listSchoolGrades(opts).catch(() => null),
    api.listPlayingStyleGrades(opts).catch(() => null),
    api.listProPotentialGrades(opts).catch(() => null),
    prior().catch(() => null),
  ]);
  if (roster && valid(roster) && roster.season === year) {
    const players = roster.data.filter((p) => p.team_key === team);
    const commits = feed.data.filter(
      (p) => baylor(p.school?.name) && (p.committed || p.signed),
    );
    d.freshmen = players
      .filter((p) => p.class_year === "FR" && p.redshirt !== "PR")
      .map((p) => ({
        name: p.name,
        pos: p.position,
        ovr: p.overall,
        dev: p.dev_trait,
      }));
    intel.depth = rosterNeeds(players, commits);
  }
  if (!intel.depth.length) intel.warnings.push("Roster forecast unavailable");
  if (events && valid(events) && events.season === year)
    intel.reopened = reopenings(events.data, d, cal.label);
  else intel.warnings.push("Decommitment feed unavailable");
  if (previous) {
    const last = new Map(previous.map((r) => [r.id, r]));
    intel.changes = {};
    for (const r of rows) {
      if (r.stars !== 3) continue;
      const change = rivalChange(r, last.get(r.id));
      if (change) intel.changes[r.id] = change;
    }
    for (const r of previous) {
      const { gap } = race(target(r, d));
      if (gap != null) intel.previous[r.id] = gap;
    }
  } else if (weekIndex !== null && weekIndex > 0)
    intel.warnings.push("Previous gaps unavailable");
  const families: Grade[] = [];
  const peers = new Map<string, Map<string, string>>();
  function register(
    name: string,
    entries: {
      name: string;
      letter: string;
      team_key?: number;
      rank: number;
    }[],
    detail?: string,
  ) {
    const us = entries.find((r) =>
      team != null ? r.team_key === team : baylor(r.name),
    );
    if (!us?.letter || us.letter === "Incomplete") return;
    families.push({ name, letter: us.letter, rank: us.rank, detail });
    peers.set(name, new Map(entries.map((x) => [teamKey(x.name), x.letter])));
  }
  if (grades && valid(grades) && grades.period.id === feed.period.id)
    for (const g of grades.data) register(g.grade, g.rows);
  else intel.warnings.push("School grades unavailable");
  if (styles && valid(styles) && styles.period.id === feed.period.id)
    for (const g of styles.data)
      for (const arch of g.archetypes)
        register("Playing Style · " + arch, g.rows, g.stat);
  else intel.warnings.push("Playing style unavailable");
  if (pro && valid(pro) && pro.period.id === feed.period.id)
    for (const g of pro.data)
      register("Pro Potential · " + g.position_group, g.rows);
  else intel.warnings.push("Pro potential unavailable");
  d.schoolGrades = Object.fromEntries(families.map((g) => [g.name, g.letter]));
  for (const r of rows) {
    const grade = fit(
      { position: r.pos, dealbreaker: r.deal, archetype: r.archetype },
      families,
    );
    if (!grade) continue;
    const rivals: Record<string, string> = {};
    for (const s of r.schools) {
      if (!s.name || baylor(s.name)) continue;
      const letter = peers.get(grade.name)?.get(teamKey(s.name));
      if (letter && letter !== "Incomplete") rivals[s.name] = letter;
    }
    intel.grades[r.id] = { ours: grade.letter, rivals, detail: grade.detail };
  }
  return d;
}
