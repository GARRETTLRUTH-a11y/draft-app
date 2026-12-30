import { CFB_TEAMS, CONFERENCE_ORDER } from "./cfbTeams";
import { teamKey, ReviewError, weekNumber } from "./dynasty";
import { findRuling } from "./rulings";
import { unrestricted, type TeamLimits } from "./teamLimits";
import { cpuAt } from "./autopilot";
import type { SeasonData } from "./season";
import type { readSnapshot } from "./readDynasty";

export type Matchup = {
  week: number;
  opponent: string;
  home: boolean;
  current: boolean;
};
export type School = {
  pvps: Matchup[];
  name: string;
  conference: string;
  stars: number;
  overall: number;
  offense: number;
  defense: number;
};
type Feed = Pick<
  Awaited<ReturnType<typeof readSnapshot>>,
  "league" | "members" | "standings" | "schedule"
>;

export function readLimits(value: unknown, cap = 5): TeamLimits {
  const x = value as TeamLimits;
  const valid = (v: unknown, low: number, high: number) =>
    typeof v === "number" && Number.isInteger(v) && v >= low && v <= high;
  if (
    !x ||
    (x.minPrestige !== undefined &&
      (typeof x.minPrestige !== "number" ||
        !valid(x.minPrestige * 2, 0, cap * 2))) ||
    (x.minOverall != null && !valid(x.minOverall, 1, x.maxOverall ?? 99)) ||
    (x.conferenceMode !== undefined &&
      !["include", "exclude"].includes(x.conferenceMode)) ||
    (x.conferences !== undefined &&
      (!Array.isArray(x.conferences) ||
        x.conferences.length > CONFERENCE_ORDER.length ||
        x.conferences.some((c) => !CONFERENCE_ORDER.includes(c)))) ||
    (x.conferenceMode === "include" && !x.conferences?.length) ||
    !valid(x.minPvp, 0, 12) ||
    (x.maxPvp !== null && !valid(x.maxPvp, x.minPvp, 12)) ||
    (x.maxOverall !== null && !valid(x.maxOverall, 1, 99)) ||
    !Array.isArray(x.excluded) ||
    x.excluded.length > CFB_TEAMS.length ||
    x.excluded.some((name) => !CFB_TEAMS.some((t) => t.name === name))
  )
    throw new ReviewError(
      "Check the prestige, OVR and PvP ranges, conferences and excluded schools.",
    );
  return {
    minPrestige: x.minPrestige ?? 0,
    minOverall: x.minOverall ?? null,
    conferences: [...new Set(x.conferences ?? [])],
    conferenceMode: x.conferenceMode ?? "exclude",
    minPvp: x.minPvp,
    maxPvp: x.maxPvp,
    maxOverall: x.maxOverall,
    excluded: [...new Set(x.excluded)],
  };
}

const conferenceKey = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]/g, "");
const conferenceNames = new Map(
  CONFERENCE_ORDER.map((c) => [conferenceKey(c), c] as const),
);
for (const [alias, name] of Object.entries({
  aac: "American",
  americanathletic: "American",
  americanathleticconference: "American",
  cusa: "Conference USA",
  mwc: "Mountain West",
  big10: "Big Ten",
  b1g: "Big Ten",
  ind: "FBS Independents",
  independent: "FBS Independents",
  independents: "FBS Independents",
  fbsindependent: "FBS Independents",
  sbc: "Sun Belt",
  midamerican: "MAC",
  b12: "Big 12",
  pac: "Pac-12",
  southeastern: "SEC",
  atlanticcoast: "ACC",
}))
  conferenceNames.set(alias, name);

// Match the roster to EA by school key. Today’s CPU-vs-user game becomes
// a PvP only if the open school is claimed before kickoff.
function matchups(room: SeasonData, feed: Feed, expected: number) {
  const { league, members, schedule, standings } = feed;
  const year = room.seasonYear;
  const label =
    league.data.current_period?.season_text || league.data.season_text || "";
  const current = weekNumber(label, year);
  if (
    !schedule ||
    schedule.season !== year ||
    schedule.data_version !== league.data_version ||
    schedule.league_id !== expected ||
    !schedule.data.length
  )
    throw new ReviewError(
      "The Dynasty schedule changed or is unavailable. Refresh to check again.",
    );
  const games = new Map<number, Matchup[]>();
  if (current === null) {
    if (/bowl|playoff|championship|off.?season/i.test(label)) return games;
    if (!/pre.?season/i.test(label))
      throw new ReviewError("Waiting for Dynasty to confirm the current week.");
  }
  const start = current ?? 0;
  const coaches = new Map<number, string>();
  for (const p of room.players) {
    if (!p.team) continue;
    const linked = members.data.filter(
      (m) =>
        m.user_id >= 0 &&
        m.user_name?.toLowerCase().trim() !== "pc-sync-01" &&
        teamKey(m.team_name) === teamKey(p.team),
    );
    if (linked.length === 1) coaches.set(linked[0].team_key, p.team);
  }
  const names = new Map(
    standings!.data.map((s) => [s.team_key, teamKey(s.name)]),
  );
  const seen = new Set<string>();
  const played = new Set(
    schedule.data
      .filter((g) => g.season === year && g.played)
      .map((g) => g.key),
  );
  for (const g of schedule.data) {
    const week = weekNumber(g.displayed_week || "", year);
    if (
      g.season !== year ||
      week === null ||
      week < start ||
      week > 15 ||
      g.bowl_name?.trim() ||
      g.played !== false ||
      played.has(g.key)
    )
      continue;
    const home = coaches.has(g.away.team_key);
    const [candidate, other] = home ? [g.home, g.away] : [g.away, g.home];
    const opponent = coaches.get(other.team_key);
    if (
      !opponent ||
      coaches.has(candidate.team_key) ||
      teamKey(opponent) !== teamKey(other.team) ||
      names.get(candidate.team_key) !== teamKey(candidate.team) ||
      cpuAt(room, opponent, week + 1) ||
      cpuAt(room, candidate.team, week + 1)
    )
      continue;
    const key = candidate.team_key + "/" + week + "/" + other.team_key;
    if (seen.has(key)) continue;
    const ruling = findRuling(
      room,
      year,
      week,
      g.away.team,
      g.home.team,
    )?.ruling;
    if (ruling && ruling.kind !== "replay") continue;
    seen.add(key);
    const list = games.get(candidate.team_key) ?? [];
    list.push({ opponent, week, home, current: week === current });
    games.set(candidate.team_key, list);
  }
  for (const list of games.values()) list.sort((a, b) => a.week - b.week);
  return games;
}

export function eligibleSchools(
  room: SeasonData,
  feed: Feed,
  cap: number,
  expected: number,
  now = Date.now(),
  limits: TeamLimits = unrestricted,
): School[] {
  const { league, members, standings } = feed;
  const info = league.data,
    period = info.current_period;
  const age = now - Date.parse(info.last_sync_at || "");
  if (
    !period ||
    period.season !== room.seasonYear ||
    info.league_id !== expected ||
    league.league_id !== expected ||
    !Number.isInteger(league.data_version) ||
    !standings?.data.length ||
    !members.data.some((m) => m.user_id >= 0) ||
    [members, standings].some(
      (x) =>
        x.league_id !== expected ||
        x.period?.id !== period.id ||
        x.period.season !== room.seasonYear ||
        x.data_version !== league.data_version,
    ) ||
    info.status !== "active" ||
    !(age >= -300000 && age <= 86400000) ||
    !/^(ok|success|succeeded|complete|completed|successful)$/i.test(
      info.last_sync_status,
    )
  )
    throw new ReviewError(
      "Waiting for a current Dynasty sync. Your progress is saved. Try again after the next sync.",
    );
  const remaining = matchups(room, feed, expected);
  const taken = new Set([
    ...room.players.map((p) => teamKey(p.team)),
    ...limits.excluded.map(teamKey),
  ]);
  const ids = new Set<number>();
  for (const m of members.data)
    if (m.user_id >= 0) {
      taken.add(teamKey(m.team_name));
      ids.add(m.team_key);
    }
  for (const g of room.genesisPicks?.matchups ?? [])
    if (
      g.seasonYear === room.seasonYear &&
      ["locked", "open"].includes(g.status)
    ) {
      taken.add(teamKey(g.homeTeam));
      taken.add(teamKey(g.awayTeam));
    }
  const rows = standings.data;
  return CFB_TEAMS.flatMap(({ name, conference: fallback }) => {
    const key = teamKey(name);
    const matches = rows.filter((s) => teamKey(s.name) === key);
    if (
      taken.has(key) ||
      cpuAt(room, name, room.currentWeek) ||
      matches.length !== 1 ||
      CFB_TEAMS.filter((s) => teamKey(s.name) === key).length !== 1
    )
      return [];
    const s = matches[0],
      stars = s.prestige_stars;
    if (
      s.user_controlled !== false ||
      ids.has(s.team_key) ||
      !Number.isInteger(s.team_key) ||
      rows.filter((x) => x.team_key === s.team_key).length !== 1 ||
      typeof stars !== "number" ||
      !Number.isInteger(2 * stars) ||
      stars < (limits.minPrestige ?? 0) ||
      stars > 5 ||
      stars > cap
    )
      return [];
    const source =
      room.teamConferenceOverrides?.[name] || s.conference || fallback;
    const conference = conferenceNames.get(conferenceKey(source)) ?? source;
    if (
      limits.conferences?.length &&
      limits.conferences.includes(conference) !==
        (limits.conferenceMode === "include")
    )
      return [];
    const pvps = remaining.get(s.team_key) ?? [];
    if (
      pvps.length < limits.minPvp ||
      (limits.maxPvp !== null && pvps.length > limits.maxPvp) ||
      ((limits.minOverall != null || limits.maxOverall !== null) &&
        (!Number.isInteger(s.overall) ||
          s.overall < (limits.minOverall ?? 1) ||
          s.overall > (limits.maxOverall ?? 99)))
    )
      return [];
    return [
      {
        name,
        pvps,
        stars,
        conference,
        overall: s.overall,
        offense: s.offense,
        defense: s.defense,
      },
    ];
  }).sort(
    (a, b) =>
      b.stars - a.stars ||
      b.overall - a.overall ||
      a.name.localeCompare(b.name),
  );
}

// Recheck exactly what was shown, including a game that just became final.
export function confirmedSchool(
  schools: School[],
  input: Record<string, unknown>,
) {
  const s = schools.find((x) => x.name === input.team);
  if (
    !s ||
    s.stars !== input.stars ||
    s.overall !== input.overall ||
    JSON.stringify(s.pvps) !== JSON.stringify(input.pvps)
  )
    throw new ReviewError(
      "Availability, ratings or remaining PvPs changed. Refresh and review your choices.",
    );
  return s;
}
