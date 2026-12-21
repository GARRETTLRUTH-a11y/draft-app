import type { SeasonData } from "./season";
import { teamKey } from "./dynasty";
// Undefined means no change covers this game. Null means the school was vacant.
export function previousCoach(
  room: SeasonData,
  team: string,
  year: number,
  week: number,
) {
  const school = teamKey(team);
  for (const e of room.coachEvents ?? []) {
    if (
      e.year !== year ||
      e.stage < week + 1 ||
      (e.stage === week + 1 && !e.afterFinal)
    )
      continue;
    if (e.from && teamKey(e.from) === school) return e.name;
    if (e.to && teamKey(e.to) === school) return null;
  }
  return undefined;
}
