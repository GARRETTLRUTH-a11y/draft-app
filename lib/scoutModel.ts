import type { Rated } from "./warIntel";
import type { WarData } from "./warRoom";
import { letters, emptyCard, type Card } from "./scoutCard";
const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)));
export const cohort = (r: Rated) =>
  [r.stars, r.pos, r.yearType, r.archetype].join(" · ");
// CFB 27 base archetype bands from prestonchoate.dev/cfb-data-mining/recruit-generation/
function bands(r: Rated): Record<string, [number, number]> {
  if (r.stars !== 3 || r.yearType !== "HS") return {};
  const key = r.pos + " " + r.archetype;
  if (/^WR Elusive Route Runner$/i.test(key))
    return { SPD: [80, 87], ACC: [81, 90], CTH: [65, 81] };
  if (/^QB Backfield Creator$/i.test(key))
    return { SPD: [73, 82], THP: [83, 93], SAC: [77, 84] };
  if (/^(HB|RB) Backfield Threat$/i.test(key))
    return { SPD: [80, 92], BTK: [62, 71], CTH: [63, 75], CAR: [52, 67] };
  if (/^CB Boundary$/i.test(key))
    return { SPD: [83, 88], MCV: [61, 72], ZCV: [60, 70], PRS: [41, 63] };
  return {};
}
export function cutoff(r: Rated) {
  const spots = r.open
    ? 5
    : /top\s*5/i.test(r.stage)
      ? 3
      : /top\s*3|battle/i.test(r.stage)
        ? 1
        : 0;
  if (!spots) return null;
  const label = spots === 1 ? "Lead" : "Top " + spots;
  if (!r.baylor)
    return !r.open
      ? {
          risk: true,
          text: label + " · Baylor absent from shortlist. Check lockout.",
        }
      : null;
  const ours = r.schools[r.baylor - 1];
  const other = r.schools.filter((s) => s !== ours);
  const outside = r.baylor > spots;
  const called = label + " · Baylor #" + r.baylor;
  if (
    !ours ||
    ours.influence == null ||
    other.length < spots ||
    other.some((s) => !s.name || s.influence == null)
  )
    return {
      risk: outside,
      text: called + " · " + (outside ? "Outside cut" : "Limited data"),
    };
  const margin = ourMargin(0);
  function ourMargin(t: number) {
    return Math.round(
      ours.influence! +
        t * (ours.gain ?? 0) -
        other
          .map((s) => s.influence! + t * (s.gain ?? 0))
          .sort((a, b) => b - a)[spots - 1],
    );
  }
  const next =
    ours.gain != null && other.every((s) => s.gain != null)
      ? ourMargin(1)
      : null;
  return {
    risk: outside || margin <= 0 || (next != null && next <= 0),
    text:
      called +
      " · Margin " +
      margin +
      (next === null ? "" : " → " + next + " at current pace"),
  };
}
export function evaluate(rows: Rated[], d: WarData) {
  const cards = d.notes.cards || {};
  const groups = new Map<string, Rated[]>();
  const sizes = new Map<string, Rated[]>();
  for (const r of rows) {
    for (const [map, k] of [
      [groups, cohort(r)],
      [sizes, r.pos],
    ] as const) {
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(r);
    }
  }
  return rows.map((r) => {
    const card = cards[r.id] || emptyCard();
    const flags: string[] = [];
    const size = sizes.get(r.pos)!;
    for (const key of ["height", "weight"] as const) {
      const values = size.map((x) => x[key]).filter((v) => v > 0);
      if (
        values.length >= 10 &&
        values.filter((v) => v < r[key]).length >= values.length * 0.9
      )
        flags.push(key === "height" ? "Top 10% height" : "Top 10% weight");
    }
    const pool = groups.get(cohort(r))!;
    const grades = pool
      .map((p) => letters.indexOf(cards[p.id]?.pt))
      .filter((v) => v >= 0);
    const pt = letters.indexOf(card.pt);
    const comparison =
      grades.length >= 2 && pt >= 0
        ? Math.round(
            (10 * grades.reduce((n, g) => n + Math.sign(pt - g), 0)) /
              (grades.length - 1),
          )
        : 0;
    const base = bands(r);
    const signals: number[] = [];
    for (const [stat, num] of Object.entries(card.ratings)) {
      const range = base[stat];
      if (range) {
        signals.push(clamp((100 * (num - range[0])) / (range[1] - range[0])));
        if (num > range[1])
          flags.push(stat + " " + num + " exceeds base " + range[1]);
      } else {
        const others = pool
          .filter((x) => x.id !== r.id)
          .map((x) => cards[x.id]?.ratings[stat])
          .filter(Number.isFinite);
        if (others.length >= 3)
          signals.push(
            50 +
              (50 * others.reduce((a, v) => a + Math.sign(num - v), 0)) /
                others.length,
          );
        if (
          ["SPD", "ACC", "STR", "THP", "JMP", "AGI"].includes(stat) &&
          num >= 95
        )
          flags.push(stat + " " + num);
      }
    }
    const skill = signals.length
      ? Math.round(
          (signals.reduce((a, b) => a + b, 0) / signals.length - 50) * 0.32,
        )
      : 0;
    const gem = card.tag === "Gem" ? 12 : card.tag === "Bust" ? -12 : 0;
    const seed = 54 + (r.stars - 3) * 13;
    const talent = clamp(seed + comparison + skill + gem);
    const cut = d.stale ? null : cutoff(r);
    const grade = /playing time/i.test(r.deal)
      ? pt
      : letters.indexOf(r.pitch?.ours || "");
    const check =
      r.yearType === "HS" && !!r.deal && grade >= 0 && grade < 2 * r.stars - 2;
    const ask = card.ask ?? r.nil;
    const cost = ask && r.value ? clamp(100 - (50 * ask) / r.value.median) : 50;
    const acquisition = !r.reachable
      ? 0
      : clamp(
          r.parts.Competition +
            r.parts.Momentum +
            r.parts.Pipeline +
            r.parts.Grades +
            (r.baylor ? Math.max(0, 15 - 3 * (r.baylor - 1)) : 3) -
            (cut?.risk ? 10 : 0) -
            (check ? 25 : 0),
        );
    const effort = card.hours === null ? 50 : 100 - card.hours;
    const valueScore = clamp(
      0.42 * talent +
        0.28 * acquisition +
        0.12 * cost +
        0.1 * effort +
        (r.depth?.need ?? 5) * 0.8,
    );
    const instant =
      !d.stale &&
      r.yearType === "HS" &&
      r.baylor === 1 &&
      card.offer !== "Already offered" &&
      !check;
    const ready =
      instant &&
      card.offer === "First offer available" &&
      !!ask &&
      card.bid !== null &&
      card.bid >= ask;
    const overlooked =
      r.reachable && r.open && r.known && r.active <= 1 && !check;
    return {
      ...r,
      card,
      flags,
      cohortSize: pool.length,
      comparison,
      skill,
      gem,
      seed,
      talent,
      acquisition,
      valueScore,
      alert: cut,
      check,
      ask,
      cost,
      effort,
      instant,
      ready,
      overlooked,
      watch:
        r.yearType === "HS" &&
        r.stars === 4 &&
        (r.rank === 33 || r.rank === 34),
    };
  });
}
export type Scout = ReturnType<typeof evaluate>[number];
// First week, before coaching boosts. Interpolate the published NIL tuning knots.
export function nilEstimate(ask: number, bid: number) {
  if (!(ask > 0) || bid < 0) return null;
  if (ask <= 10) return 5 + 2 * Math.min(10, Math.max(-10, bid - ask));
  const pct = Math.min(200, (bid / ask) * 100);
  const knots = [
    [50, -900],
    [60, -500],
    [70, -200],
    [80, -75],
    [90, -15],
    [100, 0],
    [200, 50],
  ];
  if (pct < 50) return null;
  const i = knots.findIndex(([x], i) => i > 0 && pct <= x);
  const [a, x] = knots[i - 1],
    [b, y] = knots[i];
  return Math.round(5 + x + ((y - x) * (pct - a)) / (b - a));
}
// Average across random grade slot assignment. Excludes coach multipliers.
export function sell(c: Card, tier: number) {
  const curves = [
    [-14, -12, -10, -8, -6, -4, -1, 1, 2, 4, 8, 10, 14],
    [-20, -18, -16, -14, -10, -6, -2, 2, 4, 6, 10, 14, 20],
    [-12, -10, -8, -6, -4, -2, -1, 0, 2, 4, 6, 8, 12],
  ];
  const ids = c.grades.map((x) => letters.indexOf(x));
  if (
    ids.includes(-1) ||
    c.interests.some((v) => !v) ||
    new Set(c.interests).size !== 3
  )
    return null;
  const total =
    curves.reduce((s, row) => s + ids.reduce((n, i) => n + row[i], 0), 0) / 3;
  return Math.round(Math.max(1, 40 + 4 * tier + total - 40 * c.red));
}
const pair: Record<string, string[]> = {
  QB: ["WR", "TE", "T", "C"],
  HB: ["C", "T", "G", "FB"],
  FB: ["HB"],
  WR: ["QB"],
  TE: ["QB"],
  T: ["C", "G", "QB", "HB"],
  G: ["T", "C", "QB", "HB"],
  C: ["G", "T", "QB", "HB"],
  DE: ["DT", "OLB", "MLB"],
  DT: ["DE", "OLB", "MLB"],
  OLB: ["MLB", "DE", "DT", "CB", "FS", "SS"],
  MLB: ["DE", "DT", "OLB", "CB", "FS", "SS"],
  CB: ["OLB", "MLB", "FS", "SS"],
  FS: ["OLB", "MLB", "CB", "SS"],
  SS: ["OLB", "MLB", "CB", "FS"],
  K: [],
  P: [],
  LS: [],
};
const pos = (v: string) =>
  (
    ({
      LT: "T",
      RT: "T",
      LG: "G",
      RG: "G",
      RB: "HB",
      LE: "DE",
      RE: "DE",
      LEDG: "DE",
      REDG: "DE",
      EDGE: "DE",
      LDE: "DE",
      RDE: "DE",
      SAM: "OLB",
      WILL: "OLB",
      LOLB: "OLB",
      ROLB: "OLB",
      MIKE: "MLB",
    }) as Record<string, string>
  )[v] || v;
export function visit(list: string[]) {
  const positions = list.map(pos);
  return positions.map((v) => {
    if (!Object.hasOwn(pair, v)) return null;
    const max =
      v === "WR" ? 3 : ["QB", "HB", "K", "P", "LS"].includes(v) ? 1 : 2;
    return (
      5 *
      (positions.filter((p) => pair[v].includes(p)).length -
        Math.max(0, positions.filter((p) => v === p).length - max))
    );
  });
}
export function suggest(anchor: Scout, rows: Scout[]) {
  const out = [anchor];
  while (out.length < 4) {
    const pick = rows
      .filter((r) => r.reachable && !r.check && !out.includes(r) && !r.open)
      .map((r) => {
        const scores = visit([...out, r].map((p) => p.pos));
        return {
          r,
          scores,
          sum: scores.reduce<number>((a, b) => a + (b ?? 0), 0),
        };
      })
      .filter(
        (x) =>
          x.scores.every((n) => n !== null && n >= 0) && x.scores.at(-1)! > 0,
      )
      .sort((a, b) => b.sum - a.sum || b.r.valueScore - a.r.valueScore)[0];
    if (!pick) break;
    out.push(pick.r);
  }
  return out;
}
