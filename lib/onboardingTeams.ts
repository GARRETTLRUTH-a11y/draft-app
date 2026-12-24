import { CFB_TEAMS } from "./cfbTeams";
import { teamKey, ReviewError } from "./dynasty";
import { cpuAt } from "./autopilot";
import type { SeasonData } from "./season";
import type { readSnapshot } from "./readDynasty";

export type School = {
  name: string;
  conference: string;
  stars: number;
  overall: number;
  offense: number;
  defense: number;
};
type Feed = Pick<
  Awaited<ReturnType<typeof readSnapshot>>,
  "league" | "members" | "standings"
>;

export function eligibleSchools(
  room: SeasonData,
  { league, members, standings }: Feed,
  cap: number,
  expected: number,
  now = Date.now(),
): School[] {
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
  const taken = new Set(room.players.map((p) => teamKey(p.team)));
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
  return CFB_TEAMS.flatMap(({ name }) => {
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
      stars < 0 ||
      stars > 5 ||
      stars > cap
    )
      return [];
    return [
      {
        name,
        stars,
        conference: room.teamConferenceOverrides?.[name] || s.conference,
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
