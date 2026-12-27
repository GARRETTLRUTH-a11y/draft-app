import type { SchoolGradesResponse, StandingsResponse } from "cfb27-dynasty";
import { endLine, sealEdition, checkEdition } from "./editionSeal";
import { stripIndex } from "./weekIndex";

const conferences = ["ACC", "Big Ten", "Big 12", "SEC"];
function power(name: string) {
  const code = name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/conference$/, "");
  return (
    {
      acc: "ACC",
      atlanticcoast: "ACC",
      bigten: "Big Ten",
      big10: "Big Ten",
      b1g: "Big Ten",
      big12: "Big 12",
      bigxii: "Big 12",
      bigtwelve: "Big 12",
      sec: "SEC",
      southeastern: "SEC",
    } as Record<string, string>
  )[code];
}
export function stability(
  grades: SchoolGradesResponse | null,
  standings: StandingsResponse | null,
) {
  if (
    !grades ||
    !standings ||
    grades.league_id !== standings.league_id ||
    grades.period.season !== standings.period.season
  )
    return null;
  const schools = new Map(standings.data.map((t) => [t.team_key, t]));
  const rows = grades.data.find(
    (g) => g.grade.toLowerCase() === "coach stability",
  )?.rows;
  if (
    !rows?.length ||
    new Set(rows.map((r) => r.team_key)).size !== schools.size ||
    rows.some((r) => r.team_key == null || !schools.has(r.team_key))
  )
    return null;
  const eligible = rows.flatMap((r) => {
    const school = schools.get(r.team_key!)!;
    if (
      !Number.isInteger(r.rank) ||
      r.rank < 1 ||
      !/^[A-F][+-]?$/.test(r.letter)
    )
      return [];
    return [
      {
        name: school.name,
        conference: power(school.conference),
        rank: r.rank,
        letter: r.letter,
      },
    ];
  });
  if (
    !eligible.length ||
    conferences.some((c) => !eligible.some((r) => r.conference === c))
  )
    return null;
  const teams = eligible
    .filter((r) => r.conference && r.rank > (eligible.length + 1) / 2)
    .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));
  return {
    teams,
    total: eligible.length,
    prior: grades.period.id !== standings.period.id,
  };
}
export type Stability = ReturnType<typeof stability>;
export const watchTitle = "## 🔥 Coach Stability";
export function watchText(
  data: Stability,
  tag: (s: string) => string = (s) => s,
) {
  if (!data) return "Coach Stability grades unavailable for this edition.";
  const { teams, total, prior } = data;
  const header =
    "Power Four · Bottom 50% nationally · " +
    teams.length +
    " schools\nGrade and national rank out of " +
    total +
    " · Lowest stability first in each conference." +
    (prior ? " Latest available grades from a prior period." : "");
  const groups = conferences.map((c) => {
    const list = teams.filter((t) => t.conference === c);
    return (
      "### " +
      c +
      " · " +
      list.length +
      "\n" +
      (list
        .map((t) => tag(t.name) + " · **" + t.letter + "** · #" + t.rank)
        .join("\n") || "None")
    );
  });
  return [header, ...groups].join("\n\n");
}
export function insertWatch(original: string[], body: string) {
  const posts = original.map(stripIndex);
  const i = posts.length - 1;
  if (
    !checkEdition(posts) ||
    posts.some((p) => p.includes(watchTitle)) ||
    !posts[i].startsWith(endLine + "\n## 🔗 League Links")
  )
    return null;
  posts[i] =
    endLine +
    "\n" +
    watchTitle +
    "\n\n" +
    body +
    "\n\n" +
    posts[i].replace(/#edition-[a-f0-9]{32}/, "#edition-" + "0".repeat(32));
  return posts[i].length <= 2000 ? sealEdition(posts) : null;
}
