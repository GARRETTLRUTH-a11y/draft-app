import { teamKey } from "../lib/dynasty";
import { lineWeek, scored } from "../lib/modelReport";
import { ruleGame } from "../lib/ruleGame";
import type { SeasonData } from "../lib/season";

// Approved historical notation for the one Week 3 game. Never settle or
// correct a ticket from this migration, including when teams are reversed.
export function techRuling(room: SeasonData) {
  const matches = (room.genesisPicks?.matchups || []).filter(
    (m) =>
      m.seasonYear === 2029 &&
      lineWeek(m) === 3 &&
      [teamKey(m.awayTeam), teamKey(m.homeTeam)].sort().join("/") ===
        "georgiatech/michiganstate",
  );
  if (matches.length !== 1)
    return { status: "No unique match", count: matches.length };
  const m = matches[0];
  const away = teamKey(m.awayTeam) === "georgiatech" ? 35 : 28;
  if (!scored(m) || m.finalAwayScore !== away || m.finalHomeScore !== 63 - away)
    return { status: "Score needs review", state: m.status };
  if (m.ruling) return { status: "Already recorded", kind: m.ruling.kind };
  const next = ruleGame(room, {
    id: m.id,
    kind: "accept",
    away,
    home: 63 - away,
    note: "Georgia Tech won 35–28. The game disconnected. Michigan State was designated for a force loss. Genesis uses the commissioner-confirmed score for picks and league history.",
  });
  const check = structuredClone(next);
  const edited = check.genesisPicks!.matchups.find((x) => x.id === m.id)!;
  delete edited.ruling;
  delete edited.previousRulings;
  if (JSON.stringify(room) !== JSON.stringify(check))
    throw Error("Unexpected change to game data");
  return { status: "Verified 35-28", next };
}
