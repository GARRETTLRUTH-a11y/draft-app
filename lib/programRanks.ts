import type { Athlete } from "./programs";
export function allGenesis(players: Athlete[]) {
  const positions: [string, RegExp, number][] = [
    ["QB", /^QB$/, 1],
    ["RB", /^(HB|RB|FB)$/, 1],
    ["WR", /^WR$/, 3],
    ["TE", /^TE$/, 1],
    ["OL", /^(LT|LG|C|RG|RT|OL)$/, 5],
    ["DL", /^(LE|RE|DT|LEDG|REDG|EDGE|DE|DL)$/, 4],
    ["LB", /LB$|^(MIKE|SAM|WILL)$/, 3],
    ["DB", /^(DB|CB|SS|FS|S)$/, 4],
    ["K", /^K$/, 1],
  ];
  return positions.flatMap(([unit, regex, n]) =>
    players
      .filter((p) => regex.test(p.pos) && p.impact > 0)
      .sort(
        (a, b) =>
          b.impact - a.impact ||
          b.overall - a.overall ||
          a.name.localeCompare(b.name),
      )
      .slice(0, n * 2)
      .map((p, i) => ({ unit, tier: i < n ? 1 : 2, p })),
  );
}
