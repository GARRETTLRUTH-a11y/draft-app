// Only the commissioner sees the exclusion list. Players get the eligibility limits and qualifying teams.
export type TeamLimits = {
  minPrestige?: number;
  minOverall?: number | null;
  conferences?: string[];
  conferenceMode?: "include" | "exclude";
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
  const {
    minPvp,
    maxPvp,
    maxOverall,
    minPrestige = 0,
    minOverall,
    conferences = [],
  } = limits;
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
    (minPrestige
      ? minPrestige === cap
        ? cap.toFixed(1)
        : minPrestige.toFixed(1) + "–" + cap.toFixed(1)
      : "≤ " + cap.toFixed(1)) + " ★",
    (minOverall
      ? maxOverall === null
        ? "≥ " + minOverall
        : minOverall === maxOverall
          ? String(minOverall)
          : minOverall + "–" + maxOverall
      : maxOverall === null
        ? "Any"
        : "≤ " + maxOverall) + " OVR",
    conferences.length
      ? (limits.conferenceMode === "include" ? "Only " : "Except ") +
        conferences.join(", ")
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function publicLimits(limits: TeamLimits): PlayerLimits {
  const {
    minPvp,
    maxPvp,
    maxOverall,
    minOverall,
    minPrestige,
    conferences,
    conferenceMode,
  } = limits;
  return {
    minPvp,
    maxPvp,
    maxOverall,
    minOverall,
    minPrestige,
    conferences,
    conferenceMode,
  };
}

export const powerFour = ["ACC", "Big Ten", "Big 12", "SEC"] as const;
export function powerFourOnly(limits: TeamLimits): TeamLimits {
  return { ...limits, conferenceMode: "include", conferences: [...powerFour] };
}
