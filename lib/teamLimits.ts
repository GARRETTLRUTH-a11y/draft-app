// Only the commissioner sees the exclusion list. Players get the numeric limits and qualifying teams.
export type TeamLimits = {
  minPvp: number;
  maxPvp: number | null;
  maxOverall: number | null;
  excluded: string[];
};
export type PlayerLimits = Omit<TeamLimits, "excluded">;
export const unrestricted: TeamLimits = {
  minPvp: 0,
  maxPvp: null,
  maxOverall: null,
  excluded: [],
};
export const newCoachLimits: TeamLimits = { ...unrestricted, minPvp: 2 };
export function describeLimits(cap: number, limits: PlayerLimits) {
  const { minPvp, maxPvp, maxOverall } = limits;
  const range =
    maxPvp === null
      ? minPvp
        ? minPvp + "+"
        : "Any"
      : maxPvp === minPvp
        ? String(minPvp)
        : minPvp + "–" + maxPvp;
  return [
    range + " " + (range === "1" ? "PvP" : "PvPs"),
    "≤ " + cap + " ★",
    maxOverall === null ? "Any OVR" : "≤ " + maxOverall + " OVR",
  ].join(" · ");
}

export function publicLimits({
  minPvp,
  maxPvp,
  maxOverall,
}: TeamLimits): PlayerLimits {
  return { minPvp, maxPvp, maxOverall };
}
