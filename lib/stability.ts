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
  previous: SchoolGradesResponse | null = null,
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
    !rows?.length || rows.length !== schools.size ||
    new Set(rows.map((r) => r.team_key)).size !== schools.size ||
    rows.some((r) => r.team_key == null || !schools.has(r.team_key))
  )
    return null;
  const old = previous?.data.find(g => g.grade.toLowerCase() === "coach stability")?.rows;
  const ranks = new Map<number, number>();
  if (grades.period.id === standings.period.id && previous &&
      previous.period.id !== grades.period.id && previous.period.season === grades.period.season &&
      previous.league_id === grades.league_id && old?.length === rows.length &&
      new Set(old.map(r => r.team_key)).size === rows.length) {
    for (const r of old)
      if (r.team_key != null && Number.isInteger(r.rank) && r.rank > 0 &&
          r.rank <= old.length && /^[A-F][+-]?$/.test(r.letter)) ranks.set(r.team_key, r.rank);
  }
  const eligible = rows.flatMap((r) => {
    const school = schools.get(r.team_key!)!;
    if (
      !Number.isInteger(r.rank) ||
      r.rank < 1 || r.rank > rows.length ||
      !/^[A-F][+-]?$/.test(r.letter)
    )
      return [];
    const before = ranks.get(school.team_key);
    return [
      {
        change: before == null ? null : before - r.rank,
        name: school.name,
        conference: power(school.conference),
        rank: r.rank,
        letter: r.letter,
      },
    ];
  });
  if (
    !eligible.length ||
    conferences.some((c) => !standings.data.some((r) => power(r.conference) === c))
  )
    return null;
  const teams = eligible
    .filter((r) => r.conference && r.rank > (rows.length + 1) / 2)
    .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));
  return {
    teams,
    total: rows.length,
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
    (teams.some(t => t.change != null)
      ? " · Weekly rank change: ↑ improved, ↓ fell, = unchanged, — unavailable."
      : " · Weekly change unavailable.") +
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
        .map((t) => {
          const d = t.change;
          const move = d == null ? "—" : d > 0 ? "↑" + d : d < 0 ? "↓" + -d : "=";
          return tag(t.name) + " · **" + t.letter + "** · #" + t.rank + " " + move;
        })
        .join("\n") || "None")
    );
  });
  return [header, ...groups].join("\n\n");
}
export function insertWatch(original: string[], body: string, refresh = false) {
  const posts = original.map(stripIndex);
  const i = posts.length - 1;
  if (!checkEdition(posts)) return null;
  const footer = "\n\n" + endLine + "\n## 🔗 League Links";
  const split = posts[i].indexOf(footer);
  if (refresh && posts[i].startsWith(endLine + "\n" + watchTitle + "\n\n") && split > 0)
    posts[i] = posts[i].slice(split + 2);
  if (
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
