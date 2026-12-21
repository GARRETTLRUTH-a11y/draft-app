import type { SeasonData, GenesisPickMatchup } from "./season";
import { teamKey, weekNumber } from "./dynasty";

type Control = Pick<SeasonData, "seasonYear" | "cpuTerms">;
// Room stages start at 1 (Week 0). Restoring a coach closes the interval,
// leaving past results intact, even if the same school goes on CPU again.
export function cpuAt(
  room: Control,
  school: string | null | undefined,
  stage: number,
) {
  return (
    !!school &&
    !!room.cpuTerms?.some(
      (t) =>
        t.season === room.seasonYear &&
        teamKey(t.team) === teamKey(school) &&
        t.from <= stage &&
        (t.until === undefined || stage < t.until),
    )
  );
}
export function cpuMatch(
  room: SeasonData,
  m: Pick<
    GenesisPickMatchup,
    "seasonYear" | "stage" | "seasonWeek" | "awayTeam" | "homeTeam"
  >,
) {
  if (m.seasonYear !== room.seasonYear) return false;
  const stage =
    m.seasonWeek ??
    (weekNumber(m.stage || "", m.seasonYear) ?? room.currentWeek - 1) + 1;
  return cpuAt(room, m.awayTeam, stage) || cpuAt(room, m.homeTeam, stage);
}
export function setCpu(
  room: SeasonData,
  team: string,
  enabled: boolean,
  at = new Date().toISOString(),
): SeasonData {
  const { currentWeek: from, seasonYear: season, cpuTerms = [] } = room;
  if (!teamKey(team) || cpuAt(room, team, from) === enabled) return room;
  const next = {
    ...room,
    cpuTerms: enabled
      ? [...cpuTerms, { team, season, from }]
      : cpuTerms.map((t) =>
          t.season === season &&
          teamKey(t.team) === teamKey(team) &&
          t.until === undefined
            ? { ...t, until: from }
            : t,
        ),
  };
  // Void only ungraded lines newly affected by this change. The existing
  // void workflow releases pending stakes and keeps the original slips.
  if (enabled && room.genesisPicks) {
    next.genesisPicks = {
      ...room.genesisPicks,
      matchups: room.genesisPicks.matchups.map((m) =>
        (m.status === "open" || m.status === "locked") &&
        !cpuMatch(room, m) &&
        cpuMatch(next, m)
          ? { ...m, status: "voided" as const, voidedAt: at, cpuOnly: true }
          : m,
      ),
    };
  }
  return next;
}

// One-time Genesis roster correction for the remainder of the 2029 season.
// A closed interval is an explicit commissioner decision. Never reopen it.
export function seedHouston(room: SeasonData) {
  if (
    room.seasonYear !== 2029 ||
    room.currentWeek < 4 ||
    room.players.filter((p) => p.team === "Houston").length !== 1 ||
    room.cpuTerms?.some(
      (t) => t.season === 2029 && teamKey(t.team) === "houston",
    )
  )
    return room;
  return setCpu(room, "Houston", true);
}
