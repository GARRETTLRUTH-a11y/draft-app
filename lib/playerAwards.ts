import type { Game, GameResponse } from "cfb27-dynasty";
import { teamKey } from "./dynasty";

// Score game rows in hundredths. Keep exact ties, including half sacks.
const offense = [
  ["passYards", 4, "pass yds"],
  ["passTD", 400, "pass TD"],
  ["passINT", -200, "INT thrown"],
  ["rushYards", 10, "rush yds"],
  ["rushTD", 600, "rush TD"],
  ["rushFumbles", -200, "fumbles"],
  ["receiveReceptions", 50, "rec"],
  ["receivingYards", 10, "rec yds"],
  ["receiveTouchdowns", 600, "rec TD"],
] as const;
const defense = [
  ["defenseTotalTackles", 100, "TKL"],
  ["defenseTacklesForLoss", 100, "TFL"],
  ["defenseSacks", 300, "sacks"],
  ["defenseInterceptions", 500, "INT"],
  ["defensePassDeflections", 100, "PD"],
  ["defenseFumbleForced", 300, "FF"],
  ["defenseFumbleRecoveries", 300, "FR"],
  ["defenseSafety", 200, "safety"],
  ["defenseBlockKicks", 200, "blocked kicks"],
  ["defenseTouchdowns", 600, "def TD"],
] as const;

type Json = Record<string, unknown>;
const object = (x: unknown): x is Json =>
  !!x && typeof x === "object" && !Array.isArray(x);
const clean = (x: unknown) =>
  typeof x === "string"
    ? x
        .replace(/[\r\n<>@]/g, " ")
        .trim()
        .slice(0, 60)
    : "";
export type Performance = {
  name: string;
  school: string;
  opponent: string;
  position: string;
  score: string;
  points: number;
  line: string;
  // Keep only published box-score categories, with numeric values for the recap.
  figures?: Partial<
    Record<(typeof offense | typeof defense)[number][0], number>
  >;
};
export type BoxLeaders = { offense: Performance[]; defense: Performance[] };
export function topPlayers(candidates: Performance[]) {
  const max = Math.max(0, ...candidates.map((p) => p.points));
  return candidates
    .filter((p) => p.points === max && max > 0)
    .sort(
      (a, b) =>
        a.school.localeCompare(b.school) || a.name.localeCompare(b.name),
    );
}
function evaluate(stats: Json, unit: keyof BoxLeaders) {
  const parts: string[] = [];
  const figures: NonNullable<Performance["figures"]> = {};
  let total = 0;
  for (const [key, weight, label] of unit === "offense" ? offense : defense) {
    const n = stats[key];
    if (typeof n !== "number" || !Number.isFinite(n) || n === 0) continue;
    figures[key] = n;
    total += weight * n;
    parts.push(n + " " + label);
  }
  return { points: Math.round(total) / 100, line: parts.join(" · "), figures };
}

// Never infer a human side from the order of the teams in the box score.
export function gameLeaders(
  game: Game,
  res: GameResponse,
  league: number,
  version: number,
  eligible: Map<number, string>,
): (BoxLeaders & {leaders?:string[]}) | null {
  const g = res.data,
    box = g?.box_score;
  if (
    res.league_id !== league ||
    res.data_version !== version ||
    res.season !== game.season ||
    !g?.played ||
    g.key !== game.key ||
    g.season !== game.season ||
    g.kind !== game.kind ||
    g.displayed_week !== game.displayed_week ||
    !box ||
    box.Success === false ||
    !Array.isArray(box.Players) ||
    !box.Players.length
  )
    return null;
  const teams = [];
  for (const key of ["home", "away"] as const) {
    const side = game[key],
      other = game[key === "home" ? "away" : "home"],
      detail = g[key];
    const team = key === "home" ? box.Home : box.Away;
    if (
      !detail ||
      detail.team_key !== side.team_key ||
      detail.user_id !== side.user_id ||
      detail.score !== side.score ||
      !object(team) ||
      Number(team.Score) !== side.score
    )
      return null;
    teams.push({
      side,
      other,
      school: eligible.get(side.team_key),
      abbrev: clean(team.Abbrev),
      name: teamKey(clean(team.Name)),
    });
  }
  const groups: BoxLeaders = { offense: [], defense: [] };
  const seen = new Set<number>();
  const leaders:string[]=[];
  for (const p of box.Players) {
    if (!object(p) || !clean(p.Name) || !object(p.Stats)) continue;
    const abbrev = clean(p.TeamAbbrev),
      team = teamKey(clean(p.Team));
    const matches = teams.filter((t) =>
      abbrev && t.abbrev
        ? abbrev === t.abbrev
        : (team && (t.name === team || teamKey(t.side.team) === team)) ||
          p.Team === t.side.team_key,
    );
    if (matches.length !== 1) continue;
    const { side, other, school } = matches[0];
    if (
      !school ||
      side.user_id < 0 ||
      side.user_name?.toLowerCase() === "pc-sync-01"
    )
      continue;
    const base = {
      school,
      name: clean(p.Name),
      position: clean(p.Position),
      opponent: eligible.get(other.team_key) ?? other.team,
      score:
        (side.score > other.score ? "W " : "L ") +
        side.score +
        "–" +
        other.score,
    };
    for (const unit of ["offense", "defense"] as const) {
      const result = evaluate(p.Stats, unit);
      if (result.points > 0) {
        if(unit==="offense"){
          const attempts=p.Stats.passAttempts??p.Stats.passAtt??p.Stats.passAttempt;
          const completions=p.Stats.passCompletions??p.Stats.passComp??p.Stats.passComplete??p.Stats.passCompleted;
          const rating=typeof attempts==="number"&&Number.isInteger(attempts)&&attempts>=15&&typeof completions==="number"&&Number.isInteger(completions)&&completions>=0&&completions<=attempts&&typeof p.Stats.passYards==="number"?
          Math.round((8.4*p.Stats.passYards+330*(result.figures.passTD??0)+100*completions-200*(result.figures.passINT??0))/attempts*10)/10:undefined;
          leaders.push(JSON.stringify([base.name,base.school,{...result.figures,rating}]))
        }
        groups[unit].push({ ...base, ...result });
        seen.add(side.team_key);
      }
    }
  }
  if (seen.size !== eligible.size) return null;
  return {
    leaders,
    offense: topPlayers(groups.offense),
    defense: topPlayers(groups.defense),
  };
}
