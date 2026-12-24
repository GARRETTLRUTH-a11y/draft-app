import { teamKey } from "./dynasty";
import { unit } from "./scouting";
import { target, byRank, type Target, type WarData } from "./warRoom";
import type { RosterPlayer, Recruit } from "cfb27-dynasty";

export type Pitch = {
  ours: string;
  rivals: Record<string, string>;
  detail?: string;
};
export type Intel = {
  users: string[];
  depth: ReturnType<typeof rosterNeeds>;
  grades: Record<number, Pitch>;
  reopened: Record<number, { from: string; when: string; fresh: boolean }>;
  previous: Record<number, number>;
  changes?: Record<number, { active: number; peak: number }>;
  warnings: string[];
  synced: string;
};
export type SnapshotPlan = {
  period: number;
  label: string;
  at: string;
  actions: ReturnType<typeof actionPlan>;
};
export function group(pos: string) {
  const k = unit((pos || "").toUpperCase());
  if (["HB", "RB", "TB"].includes(k)) return "RB";
  if (["LDE", "RDE", "DT", "DL"].includes(k)) return "DL";
  if (["ILB", "OLB", "LB"].includes(k)) return "LB";
  return k;
}
const starters: Record<string, number> = {
  QB: 1,
  RB: 2,
  FB: 1,
  WR: 3,
  TE: 2,
  OL: 5,
  DL: 4,
  LB: 3,
  DB: 5,
  K: 1,
  P: 1,
};
export function rosterNeeds(players: RosterPlayer[], commits: Recruit[]) {
  if (!players.length) return [];
  const positions = new Set([
    ...Object.keys(starters),
    ...players.map((p) => group(p.position)),
    ...commits.map((p) => group(p.position)),
  ]);
  return [...positions]
    .filter((pos) => !!pos && pos !== "ATH")
    .map((pos) => {
      const list = players
        .filter((p) => group(p.position) === pos)
        .sort((a, b) => b.overall - a.overall);
      const graduating = (p: RosterPlayer) =>
        p.class_year === "SR" && p.redshirt !== "CU";
      const returning = list.filter((p) => !graduating(p));
      const start = starters[pos] ?? 1;
      const outgoing = list
        .filter((p) => p.redshirt !== "CU")
        .slice(0, start)
        .filter(graduating);
      const signed = commits.filter((p) => group(p.position) === pos).length;
      const goal = start * (["P", "K", "FB", "LS"].includes(pos) ? 1 : 2);
      const gap = Math.max(0, goal - returning.length - signed);
      const drop =
        outgoing.length && returning.length
          ? Math.max(0, outgoing[0].overall - returning[0].overall)
          : 0;
      const need =
        gap > 0
          ? 10
          : outgoing.length && drop >= 5
            ? 8
            : outgoing.length
              ? 6
              : list.length > returning.length
                ? 3
                : 0;
      return {
        pos,
        total: list.length,
        seniors: list.length - returning.length,
        starters: outgoing.length,
        remaining: returning.length,
        best: returning[0]?.overall ?? null,
        incoming: signed,
        goal,
        gap,
        need,
        drop,
      };
    })
    .sort(
      (a, b) =>
        b.need - a.need ||
        b.gap - a.gap ||
        b.starters - a.starters ||
        a.pos.localeCompare(b.pos),
    );
}

const letters = [
  "F",
  "D-",
  "D",
  "D+",
  "C-",
  "C",
  "C+",
  "B-",
  "B",
  "B+",
  "A-",
  "A",
  "A+",
];
export function race(r: Target) {
  const ours = r.baylor === null ? null : r.schools[r.baylor - 1];
  const rivals = r.schools.filter((s) => s !== ours);
  const complete =
    rivals.length > 0 && rivals.every((s) => s.name && s.influence != null);
  const leader = complete
    ? [...rivals].sort((x, y) => y.influence! - x.influence!)[0]
    : null;
  const gap =
    leader && ours?.influence != null
      ? leader.influence! - ours.influence
      : null;
  const pace =
    leader?.gain != null && ours?.gain != null ? ours.gain - leader.gain : null;
  // The strongest rival today may be overtaken by another before Baylor closes.
  let eta: number | null = null;
  if (
    gap !== null &&
    gap > 0 &&
    ours?.gain != null &&
    rivals.every((x) => x.gain != null)
  ) {
    const weeks = rivals.map((x) => {
      const deficit = x.influence! - ours.influence!;
      const gain = ours.gain! - x.gain!;
      return deficit <= 0 ? 0 : gain > 0 ? Math.ceil(deficit / gain) : Infinity;
    });
    const n = Math.max(...weeks);
    if (
      Number.isFinite(n) &&
      rivals.every(
        (x) => ours.influence! + n * ours.gain! >= x.influence! + n * x.gain!,
      )
    )
      eta = n;
  }
  return { gap, pace, eta, leader: leader?.name ?? null };
}

function nilValue(row: Target, rows: Target[]) {
  const ask = row.nil;
  if (!ask || !row.rank) return null;
  const pool = rows.filter(
    (p) =>
      p.id !== row.id &&
      p.stars === row.stars &&
      p.nil &&
      p.rank &&
      group(p.pos) === group(row.pos),
  );
  const exact = pool.filter((p) => p.pos === row.pos);
  const peers = (exact.length >= 3 ? exact : pool)
    .sort(
      (a, b) => Math.abs(a.rank! - row.rank!) - Math.abs(b.rank! - row.rank!),
    )
    .slice(0, 8);
  if (peers.length < 3) return null;
  const costs = peers.map((p) => p.nil!).sort((a, b) => a - b);
  const mid = Math.floor(costs.length / 2);
  const median =
    costs.length % 2 ? costs[mid] : (costs[mid] + costs[mid - 1]) / 2;
  return {
    median,
    peers: costs.length,
    group: exact.length >= 3 ? row.pos : group(row.pos),
    saving: Math.round(100 * (1 - ask / median)),
  };
}
const limit = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
export function assess(d: WarData) {
  const rows = d.rows.map((r) => target(r, d));
  const pools = new Map<string, Target[]>();
  const key = (r: Target) => r.stars + ":" + group(r.pos);
  for (const r of rows) {
    const k = key(r);
    if (!pools.has(k)) pools.set(k, []);
    pools.get(k)!.push(r);
  }
  const intel = d.intel;
  const users = new Set(intel?.users || []);
  return rows
    .map((r) => {
      const { gap, pace, eta, leader } = race(r);
      const depth = intel?.depth.find((n) => n.pos === group(r.pos));
      const pitch = intel?.grades[r.id];
      const prior = intel?.previous[r.id];
      const reopened = intel?.reopened[r.id];
      const userSchools = r.schools.filter(
        (s) => users.has(teamKey(s.name)) && teamKey(s.name) !== "baylor",
      );
      const rivals = r.schools.filter((s) => teamKey(s.name) !== "baylor");
      const active = rivals.filter((t) => t.gain !== null && t.gain > 0).length;
      const known =
        rivals.length > 0 && rivals.every((t) => t.name && t.gain != null);
      const ours = letters.indexOf(pitch?.ours || "");
      const others = Object.values(pitch?.rivals || {})
        .map((v) => letters.indexOf(v))
        .filter((x) => x >= 0);
      const edge =
        ours >= 0 && others.length ? ours - Math.max(...others) : null;
      const value = nilValue(r, pools.get(key(r))!);
      const favorable = !!pitch && ours >= 7 && (edge === null || edge >= 0);
      const reachable = !!r.baylor || r.open === true;
      const slipping =
        gap !== null &&
        gap > 0 &&
        pace !== null &&
        pace < 0 &&
        prior !== undefined &&
        gap > prior;
      const late = /top\s*3|battle/i.test(r.stage);
      const chase = !d.stale && eta !== null && eta <= 3;
      const cut =
        !d.stale &&
        gap !== null &&
        gap > 0 &&
        pace !== null &&
        pace <= 0 &&
        (slipping || late) &&
        (r.pin || r.baylor !== null);
      const hidden =
        !d.stale &&
        r.open &&
        known &&
        active <= 1 &&
        r.pipeline &&
        (!r.deal || favorable) &&
        !cut;
      const bargain =
        !d.stale && reachable && !!value && r.nil! <= 0.85 * value.median;
      const competition = known ? Math.max(0, 30 - 6 * active) : 15;
      const momentum =
        pace === null
          ? 12
          : pace === 0
            ? 12
            : pace > 0
              ? chase || (gap !== null && gap <= 0)
                ? 25
                : 19
              : slipping
                ? 0
                : 5;
      const parts = {
        Competition: competition,
        Momentum: momentum,
        Pipeline: r.possible ? 10 : r.tier * 4,
        Grades:
          edge == null
            ? ours < 0
              ? 5
              : limit(ours - 3, 0, 10)
            : limit(5 + edge * 2, 0, 10),
        Need: depth?.need ?? 5,
        NIL: value ? limit(Math.round(2.5 + value.saving / 10), 0, 5) : 2,
      };
      const score = Object.values(parts).reduce((a, b) => a + b, 0);
      const protect =
        !d.stale && gap !== null && gap <= 0 && pace !== null && pace < 0;
      return {
        ...r,
        score,
        parts,
        leader,
        gap,
        pace,
        eta,
        prior,
        protect,
        slipping,
        chase,
        cut,
        hidden,
        bargain,
        depth,
        pitch,
        edge,
        value,
        reopened,
        userSchools,
        active,
        known,
        reachable,
        favorable,
      };
    })
    .sort((a, b) => b.score - a.score || b.stars - a.stars || byRank(a, b));
}
export type Rated = ReturnType<typeof assess>[number];
export const signed = (n: number | null) =>
  n === null ? "—" : n > 0 ? "+" + n : String(n);
export function actionPlan(rows: Rated[]) {
  const seen = new Set<number>();
  const actions: {
    id: number;
    title: string;
    name: string;
    detail: string;
    score: number;
    pos: string;
  }[] = [];
  function add(
    title: string,
    list: Rated[],
    n: number,
    reason: (r: Rated) => string,
  ) {
    for (const r of list.filter((x) => !seen.has(x.id)).slice(0, n)) {
      seen.add(r.id);
      actions.push({
        id: r.id,
        title,
        name: r.name,
        detail: reason(r),
        score: r.score,
        pos: r.pos,
      });
    }
  }
  const pinned = [...rows].sort((a, b) => Number(b.pin) - Number(a.pin));
  add(
    "Reopened",
    pinned.filter((r) => r.reopened?.fresh && r.reachable),
    2,
    (r) => "Left " + r.reopened!.from + " · Check availability",
  );
  add(
    "Protect",
    pinned
      .filter((r) => r.protect)
      .sort((a, b) => Math.abs(a.gap!) - Math.abs(b.gap!)),
    2,
    (r) =>
      (r.gap === 0 ? "Tied · " : Math.abs(r.gap!) + " ahead · ") +
      r.leader +
      " is gaining " +
      Math.abs(r.pace!) +
      " per week",
  );
  add(
    "Push",
    pinned.filter((r) => r.chase),
    3,
    (r) =>
      r.gap +
      " behind " +
      r.leader +
      " · " +
      signed(r.pace) +
      " / wk · ~" +
      r.eta +
      " wk to catch",
  );
  add(
    "Scout",
    pinned.filter((r) => r.hidden),
    2,
    (r) =>
      (r.region || "Verify " + r.state + " region") +
      " · " +
      (r.active ? "One rival gaining" : "No rival gains") +
      (r.pitch ? " · " + r.pitch.ours + " fit" : ""),
  );
  add(
    "Reassess",
    pinned.filter((r) => r.cut).sort((a, b) => a.pace! - b.pace!),
    2,
    (r) =>
      r.gap +
      " behind " +
      r.leader +
      " · " +
      signed(r.pace) +
      " / wk · Review hours",
  );
  add(
    "Value",
    pinned
      .filter((r) => r.bargain && !r.cut)
      .sort(
        (a, b) =>
          (b.depth?.need ?? 0) - (a.depth?.need ?? 0) ||
          b.value!.saving - a.value!.saving,
      ),
    2,
    (r) =>
      r.value!.saving +
      "% below peer NIL" +
      (r.depth?.gap ? " · Short " + r.depth.gap + " at " + r.depth.pos : ""),
  );
  add(
    "Depth",
    pinned.filter((r) => r.reachable && !r.cut && r.depth?.gap),
    2,
    (r) =>
      "Projected " +
      r.depth!.pos +
      " shortage · " +
      r.depth!.gap +
      " roster spots",
  );
  add(
    "Review",
    pinned.filter((r) => r.reachable && !r.cut && (r.pin || r.baylor)),
    Math.max(0, 3 - actions.length),
    (r) =>
      r.baylor
        ? "Baylor #" + r.baylor + " · " + r.stage
        : "Pinned · " + r.stage,
  );
  return actions;
}
