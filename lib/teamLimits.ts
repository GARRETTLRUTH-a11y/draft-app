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
export const defaultPrestigeCap = 3.0;
export const prestigePolicy =
  "New coaches normally start at a school rated 3.0 stars or lower. The commissioner may adjust this limit before team selection based on when you join the season and which teams are available.";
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
    "≤ " + cap.toFixed(1) + " ★",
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
