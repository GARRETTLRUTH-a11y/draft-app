import type { Athlete, Programs } from "./programs";
import type { Recruit } from "cfb27-dynasty";
export function unit(pos: string) {
  const key = pos.toUpperCase();
  if (["LT", "RT", "LG", "RG", "C", "IOL", "OT", "OG"].includes(key))
    return "OL";
  if (["DE", "DT", "LE", "RE", "NT", "LEDG", "REDG", "EDGE"].includes(key))
    return "DL";
  if (["LOLB", "ROLB", "MLB", "WILL", "MIKE", "SAM"].includes(key)) return "LB";
  if (["CB", "FS", "SS", "S"].includes(key)) return "DB";
  return key === "HB" ? "RB" : key;
}
export function depth(
  school: Programs["schools"][number],
  all: Programs["schools"],
  commits: { pos: string }[],
) {
  const rows = (people: Athlete[], position: string) =>
    people
      .filter((p) => p.pos === position && !p.redshirt)
      .sort((a, b) => b.overall - a.overall);
  const size = (pos: string) =>
    (({ WR: 3, CB: 2, DT: 2, MLB: 2, TE: 2 }) as Record<string, number>)[pos] ||
    1;
  const strength = (people: Athlete[], pos: string) => {
    const first = rows(people, pos).slice(0, size(pos));
    return first.length
      ? first.reduce((s, p) => s + p.overall, 0) / first.length
      : 0;
  };
  return [
    ...new Set([
      ...all.flatMap((t) => t.players.map((p) => p.pos)),
      ...commits.map((p) => p.pos),
    ]),
  ]
    .map((pos) => {
      const current = rows(school.players, pos),
        returners = school.players
          .filter((p) => p.pos === pos && p.year !== "SR")
          .sort((a, b) => b.overall - a.overall);
      const starters = current.slice(0, size(pos)),
        leaving = starters.filter((p) => p.year === "SR").length;
      const incoming = commits.filter((c) => c.pos === pos).length;
      const need = Math.max(
        0,
        size(pos) +
          (pos === "K" || pos === "P" ? 0 : 1) -
          returners.length -
          incoming,
      );
      const score = strength(school.players, pos);
      const ranked = all.filter((s) => !s.cpu && strength(s.players, pos) > 0);
      return {
        pos,
        starters,
        current,
        returners,
        leaving,
        incoming,
        need,
        rank:
          score && !school.cpu
            ? 1 + ranked.filter((s) => strength(s.players, pos) > score).length
            : null,
        count: ranked.length,
      };
    })
    .sort(
      (a, b) =>
        b.need - a.need || b.leaving - a.leaving || a.pos.localeCompare(b.pos),
    );
}
export type Grade = {
  name: string;
  letter: string;
  rank: number;
  detail?: string;
  previous?: string;
};
export const norm = (s: string) =>
  (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function fit(
  r: Pick<Recruit, "dealbreaker" | "position" | "archetype">,
  grades: Grade[],
) {
  const reason = norm(r.dealbreaker);
  if (!reason) return null;
  const key =
    reason === "playingstyle"
      ? reason + norm(r.position + r.archetype)
      : reason === "propotential"
        ? reason + norm(unit(r.position))
        : reason;
  const aliases =
    reason === "playingstyle"
      ? [reason + norm(unit(r.position) + r.archetype)]
      : [];
  return (
    grades.find((g) => norm(g.name) === key) ??
    grades.find((g) => aliases.includes(norm(g.name))) ??
    null
  );
}
export function concern(grade?: Grade | null) {
  if (!grade) return false;
  const order = [
    "A+",
    "A",
    "A-",
    "B+",
    "B",
    "B-",
    "C+",
    "C",
    "C-",
    "D+",
    "D",
    "D-",
    "F",
  ];
  const i = order.indexOf(grade.letter),
    before = order.indexOf(grade.previous || "");
  return i >= 5 || (before >= 0 && i > before);
}
