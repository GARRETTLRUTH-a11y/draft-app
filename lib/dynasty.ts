import { cpuAt } from "./autopilot";
import type {
  LeagueResponse,
  MembersResponse,
  ScheduleResponse,
  StandingsResponse,
} from "cfb27-dynasty";
import type { SeasonData } from "./season";

export type WeekGame = {
  away: string;
  home: string;
  final: string | null;
};

export type DynastyWeek = {
  year: number;
  stage: number;
  label: string;
  syncedAt: string;
  games: WeekGame[];
};

export type Review = {
  week: DynastyWeek;
  rows: {
    id: number;
    team: string;
    name: string;
    roomReady: boolean;
    eaReady: boolean | null;
    autoPilot?: boolean;
    cpuOnly?: boolean;
    eligible: boolean;
    note: string;
    result: string;
    ratings?: [number, number, number];
  }[];
  warnings: string[];
  queue: WeekGame[];
};

export type Selection = {
  ready: number[];
  ratings: boolean;
  schedule: boolean;
};
export class ReviewError extends Error {}

const aliases = new Map([
  ["cal", "california"],
  ["mississippist", "mississippistate"],
  ["michiganst", "michiganstate"],
  ["floridast", "floridastate"],
  ["ncst", "ncstate"],
  ["northcarolinastate", "ncstate"],
  ["unc", "northcarolina"],
]);

export { key as teamKey };
function key(name = "") {
  const k = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return aliases.get(k) ?? k;
}

export function weekNumber(label: string, year: number) {
  const m = /^(?:(\d{4})\s+)?(?:wk\.?|week)\s*(\d{1,2})(?:\s+(\d{4}))?$/i.exec(
    label.trim(),
  );
  if (!m || (m[1] && +m[1] !== year) || (m[3] && +m[3] !== year)) return null;
  return +m[2];
}

export function currentDynastyWeek(room: SeasonData, label: string) {
  const w = room.dynastyWeek;
  return w &&
    w.year === room.seasonYear &&
    w.stage === room.currentWeek &&
    w.label === label &&
    Array.isArray(w.games)
    ? w
    : null;
}

export function gameLine(game: WeekGame) {
  return (
    game.away +
    " at " +
    game.home +
    (game.final ? " · " + game.final + " final" : "")
  );
}

// Use the room's displayed stage. Its internal index includes preseason before Week 0.
export function reviewDynasty(
  room: SeasonData,
  stage: string,
  league: LeagueResponse,
  members: MembersResponse,
  schedule: ScheduleResponse,
  standings: StandingsResponse | null,
  expectedLeague: number,
  now = Date.now(),
): Review {
  const info = league.data;
  const period = info.current_period;
  const year = room.seasonYear;
  const label = room.periodLabel?.trim() || stage;
  const week = weekNumber(stage, year);
  if (
    !Number.isSafeInteger(expectedLeague) ||
    expectedLeague <= 0 ||
    [league, members, schedule].some((r) => r.league_id !== expectedLeague) ||
    info.league_id !== expectedLeague
  )
    throw new ReviewError("This key does not belong to Genesis 27.");
  if (
    !period ||
    members.period?.id !== period.id ||
    league.data_version !== members.data_version ||
    league.data_version !== schedule.data_version ||
    !Number.isInteger(league.data_version)
  )
    throw new ReviewError("The snapshot changed during sync. Check again.");
  if (
    week === null ||
    week > 15 ||
    year !== period.season ||
    year !== members.period.season ||
    year !== schedule.season ||
    [
      info.season_text,
      period.season_text,
      members.period.season_text,
      label,
    ].some((l) => weekNumber(l, year) !== week)
  )
    throw new ReviewError(
      `Room: ${label} (${year}). Dynasty: ${info.season_text}. Sync requires the same regular-season week and year.`,
    );
  const fresh = (time: string | null) => {
    const age = now - Date.parse(time || "");
    return age >= -300000 && age <= 24 * 3600000;
  };
  if (
    info.status !== "active" ||
    !info.last_sync_at ||
    !fresh(info.last_sync_at) ||
    !/^(ok|success|succeeded|complete|completed|successful)$/i.test(
      info.last_sync_status,
    )
  )
    throw new ReviewError(
      "Dynasty needs a successful sync within the past 24 hours. Check its dashboard.",
    );
  const people = members.data.filter(
    (m) => m.user_id >= 0 && m.user_name.trim().toLowerCase() !== "pc-sync-01",
  );
  if (
    !people.length ||
    people.some(
      (m) => !fresh(m.captured_at) || typeof m.ready_to_advance !== "boolean",
    )
  )
    throw new ReviewError(
      "Missing or stale member data. Check the Dynasty sync before importing.",
    );
  const warnings: string[] = [];
  const ratings =
    standings &&
    standings.league_id === league.league_id &&
    standings.data_version === league.data_version &&
    standings.period?.id === period.id &&
    standings.period.season === year
      ? standings.data
      : [];
  if (!ratings.length)
    warnings.push("No current ratings. Existing ratings will stay in place.");
  const ready = new Set(room.readyPlayerIdsByWeek[room.currentWeek] || []);
  const teams = new Map<number, string>();
  const rows = room.players.map((p) => {
    const team = p.team || "";
    const matches = people.filter(
      (m) => key(team) && key(team) === key(m.team_name),
    );
    const m =
      matches.length === 1 &&
      room.players.filter((t) => key(t.team) === key(team)).length === 1 &&
      people.filter((t) => t.team_key === matches[0].team_key).length === 1
        ? matches[0]
        : null;
    const extension = room.extensionRequests.some(
      (e) =>
        e.week === room.currentWeek &&
        e.playerId === p.id &&
        (e.status === "pending" || e.status === "granted"),
    );
    const autoPilot =
      cpuAt(room, team, room.currentWeek) ||
      (!!m && !/^(off|none|0|false|disabled)?$/i.test(m.auto_pilot.trim()));
    const note = !m
      ? "Check team"
      : extension
        ? "Extension"
        : p.onVacation
          ? "Vacation"
          : p.noResponse24h
            ? "No response"
            : autoPilot
              ? "Autopilot"
              : "";
    if (m) teams.set(m.team_key, team);
    const standing =
      m &&
      ratings.find(
        (r) => r.team_key === m.team_key && key(r.name) === key(team),
      );
    const values: [number, number, number] | undefined = standing
      ? [standing.overall, standing.offense, standing.defense]
      : undefined;
    return {
      id: p.id,
      team,
      name: p.name,
      roomReady: ready.has(p.id),
      eaReady: m?.ready_to_advance ?? null,
      autoPilot,
      ...(cpuAt(room, team, room.currentWeek) ? { cpuOnly: true } : {}),
      eligible: !note && !!m?.ready_to_advance && !ready.has(p.id),
      note,
      result: m?.game_result || m?.opponent || "",
      ratings: values?.every((n) => Number.isInteger(n) && n > 0 && n <= 99)
        ? values
        : undefined,
    };
  });
  const missing = people.filter((m) => !teams.has(m.team_key));
  if (missing.length)
    warnings.push(
      "Unmatched Dynasty teams: " + missing.map((m) => m.team_name).join(", "),
    );
  if (!teams.size)
    throw new ReviewError(
      "No unique team matches. Review your draft claims and team assignments.",
    );
  const games: WeekGame[] = [];
  const seen = new Set<string>();
  for (const g of schedule.data) {
    if (
      g.season !== year ||
      weekNumber(g.displayed_week, year) !== week ||
      g.kind !== "user_vs_user" ||
      cpuAt(room, g.away.team, week + 1) ||
      cpuAt(room, g.home.team, week + 1) ||
      g.away.user_id < 0 ||
      g.home.user_id < 0
    )
      continue;
    const away = teams.get(g.away.team_key),
      home = teams.get(g.home.team_key);
    if (
      !away ||
      !home ||
      away === home ||
      key(away) !== key(g.away.team) ||
      key(home) !== key(g.home.team) ||
      ![g.away, g.home].every((s) =>
        people.some(
          (p) => p.team_key === s.team_key && p.user_id === s.user_id,
        ),
      )
    )
      continue;
    const pair = [away, home].sort().join("|");
    if (seen.has(pair)) continue;
    seen.add(pair);
    games.push({
      away,
      home,
      final: g.played ? g.away.score + "–" + g.home.score : null,
    });
  }
  const queue = games.filter(
    (g) =>
      !g.final &&
      !room.genesisPicks?.matchups.some(
        (m) =>
          m.seasonYear === year &&
          (m.seasonWeek === room.currentWeek ||
            (m.seasonWeek == null &&
              weekNumber(m.stage || "", year) === week)) &&
          [m.awayTeam, m.homeTeam].every((t) =>
            [key(g.away), key(g.home)].includes(key(t)),
          ),
      ),
  );
  return {
    week: {
      stage: room.currentWeek,
      year,
      label,
      syncedAt: info.last_sync_at,
      games,
    },
    rows,
    warnings,
    queue,
  };
}

// No account reassignment, unready operation, week change, or game settlement.
export function applyReview(
  room: SeasonData,
  review: Review,
  selection: Selection,
): SeasonData {
  const ids = new Set(room.readyPlayerIdsByWeek[room.currentWeek] || []);
  const sources = { ...room.readySourcesByWeek?.[room.currentWeek] };
  const players = room.players.map((p) => {
    const row = review.rows.find((r) => r.id === p.id && r.team === p.team);
    if (row?.eligible && selection.ready.includes(p.id) && !ids.has(p.id)) {
      ids.add(p.id);
      sources[p.id] = "In game";
    }
    if (!row?.ratings || !selection.ratings) return p;
    const [overallRating, offenseRating, defenseRating] = row.ratings;
    return { ...p, overallRating, offenseRating, defenseRating };
  });
  return {
    ...room,
    players,
    ...(selection.ready.length
      ? {
          readySourcesByWeek: {
            ...room.readySourcesByWeek,
            [room.currentWeek]: sources,
          },
        }
      : {}),
    readyPlayerIdsByWeek: {
      ...room.readyPlayerIdsByWeek,
      [room.currentWeek]: [...ids],
    },
    ...(selection.schedule && review.week.games.length
      ? { dynastyWeek: review.week }
      : {}),
  };
}
