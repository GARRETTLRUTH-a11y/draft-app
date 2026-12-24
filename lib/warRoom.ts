import { validCard, type Card } from "./scoutCard";
import type { Intel, SnapshotPlan } from "./warIntel";
import type { Recruit, RecruitsResponse, LeagueResponse } from "cfb27-dynasty";
import { teamKey } from "./dynasty";

// Stock CFB 27 tiers, before coaching boosts. Split-state hometowns need confirmation.
// https://collegefootball.gg/pipelines/baylor/
export const regions = [
  ["East Texas", "TX", 5],
  ["North Texas", "TX", 3],
  ["Southwest Texas", "TX", 2],
  ["Arkansas", "AR", 1],
  ["Louisiana", "LA", 1],
  ["Missouri", "MO", 1],
  ["Oklahoma", "OK", 1],
  ["Utah", "UT", 1],
  ["South Florida", "FL", 1],
  ["South Georgia", "GA", 1],
] as const;
export type Notes = {
  cards?: Record<number, Card>;
  pins: number[];
  offers: Record<
    number,
    { period: number; week: number; status: "none" | "some" }
  >;
  towns: Record<string, string>;
  tiers: Record<string, number>;
};
export const blankNotes = (): Notes => ({
  pins: [],
  offers: {},
  towns: {},
  tiers: {},
});
export type Change =
  | { kind: "scout"; id: number; value: Card }
  | { kind: "pin"; id: number; value: boolean }
  | {
      kind: "offer";
      id: number;
      period: number;
      value: "none" | "some" | "unknown";
    }
  | { kind: "town"; town: string; value: string }
  | { kind: "tier"; region: string; value: number };
export function changeNotes(
  notes: Notes,
  edit: Change,
  week: number,
): Notes | null {
  if (!edit || typeof edit !== "object") return null;
  if (edit.kind === "tier") {
    if (
      !regions.some(([name]) => name === edit.region) ||
      !Number.isInteger(edit.value) ||
      edit.value < 0 ||
      edit.value > 5
    )
      return null;
    return { ...notes, tiers: { ...notes.tiers, [edit.region]: edit.value } };
  }
  if (edit.kind === "town") {
    if (
      typeof edit.town !== "string" ||
      !/^(TX|FL|GA):[a-z0-9 .'-]{1,85}$/.test(edit.town)
    )
      return null;
    if (
      edit.value !== "" &&
      edit.value !== "Outside" &&
      !regions.some(
        ([name, state]) =>
          name === edit.value && edit.town.startsWith(state + ":"),
      )
    )
      return null;
    const towns = { ...notes.towns };
    if (edit.value) towns[edit.town] = edit.value;
    else delete towns[edit.town];
    return { ...notes, towns };
  }
  if (!Number.isSafeInteger(edit.id) || edit.id < 0) return null;
  if (edit.kind === "scout" && validCard(edit.value))
    return { ...notes, cards: { ...notes.cards, [edit.id]: edit.value } };
  if (edit.kind === "pin" && typeof edit.value === "boolean") {
    const pins = notes.pins.filter((id) => id !== edit.id);
    if (edit.value) pins.push(edit.id);
    return { ...notes, pins };
  }
  if (
    edit.kind === "offer" &&
    Number.isSafeInteger(edit.period) &&
    ["some", "none", "unknown"].includes(edit.value)
  ) {
    const offers = { ...notes.offers };
    if (edit.value === "unknown") delete offers[edit.id];
    else offers[edit.id] = { status: edit.value, period: edit.period, week };
    return { ...notes, offers };
  }
  return null;
}

const states: Record<string, string> = {
  TEXAS: "TX",
  FLORIDA: "FL",
  GEORGIA: "GA",
  ARKANSAS: "AR",
  LOUISIANA: "LA",
  MISSOURI: "MO",
  OKLAHOMA: "OK",
  UTAH: "UT",
};
function prospect(r: Recruit) {
  const raw = (r.state || "").trim().toUpperCase();
  const state = states[raw] || raw;
  const home = (r.hometown || "").split(",")[0].trim();
  const schools = (r.top_schools ?? []).map((t) => ({
    name: t.name?.trim() || "",
    gain: Number.isFinite(t.influence_this_week)
      ? t.influence_this_week!
      : null,
    influence: Number.isFinite(t.influence) ? t.influence! : null,
  }));
  const baylor = schools.findIndex((t) => teamKey(t.name) === "baylor");
  const rivals = schools.filter((_, i) => i !== baylor);
  // Missing gains and empty lists do not indicate an uncontested prospect.
  const quiet =
    rivals.length > 0 &&
    rivals.every((t) => !!t.name && t.gain !== null && t.gain <= 0);
  return {
    id: r.prospect_key,
    name: r.name || [r.first_name, r.last_name].join(" "),
    pos: r.position,
    stars: r.stars,
    height: r.height,
    weight: r.weight,
    yearType: r.class,
    rank: r.national_rank > 0 ? r.national_rank : null,
    positionRank: r.position_rank,
    home,
    state,
    stage: r.stage || "Unknown",
    archetype: r.archetype,
    deal: r.dealbreaker,
    nil:
      Number.isFinite(r.desired_nil) && r.desired_nil > 0
        ? r.desired_nil
        : null,
    schools,
    baylor: baylor < 0 ? null : baylor + 1,
    quiet,
    open: r.stage?.trim().toLowerCase() === "open",
  };
}
export function nationalBoard(
  league: LeagueResponse,
  board: RecruitsResponse,
  year: number,
  includeThree = false,
) {
  const current = league.data.current_period;
  if (
    !current ||
    current.season !== year ||
    board.period?.season !== year ||
    board.league_id !== league.league_id ||
    board.data_version !== league.data_version
  )
    throw Error("Mismatched recruiting data");
  return board.data
    .filter(
      (r) =>
        Number.isSafeInteger(r.prospect_key) &&
        !r.transfer &&
        r.committed === false &&
        !r.signed &&
        !r.school &&
        !/^(verbal|committed|signed)$/i.test(r.stage?.trim()) &&
        ([4, 5].includes(r.stars) || (includeThree && r.stars === 3)),
    )
    .map(prospect);
}
export type WarData = {
  intel?: Intel;
  schoolGrades?: Record<string, string>;
  signedResults?: Record<number, { name: string; school: string; dev: string }>;
  freshmen?: { name: string; pos: string; ovr: number; dev: string }[];
  archive?: import("./scoutLog").Log;

  threeSnapshot?: import("./threeStars").WeeklyThree;
  snapshot?: SnapshotPlan;
  rows: ReturnType<typeof nationalBoard>;
  year: number;
  week: number;
  period: number;
  label: string;
  current: string;
  stale: boolean;
  notes: Notes;
  revision: number;
};
export function target(row: ReturnType<typeof prospect>, board: WarData) {
  const { notes } = board;
  const choices = regions.filter(([, st]) => st === row.state);
  const split = ["TX", "FL", "GA"].includes(row.state);
  const town =
    split && row.home ? row.state + ":" + row.home.toLowerCase() : "";
  const region = split ? notes.towns[town] : choices[0]?.[0];
  const base = choices.find(([name]) => name === region)?.[2];
  const tier = base && region ? (notes.tiers[region] ?? base) : 0;
  const possible =
    split &&
    !region &&
    choices.some(([name, , n]) => (notes.tiers[name] ?? n) > 0);
  const check = notes.offers[row.id];
  const offer: "none" | "some" | "unknown" =
    !board.stale && check?.period === board.period && check.week === board.week
      ? check.status
      : "unknown";
  return {
    ...row,
    town,
    region,
    tier,
    possible,
    offer,
    pin: notes.pins.includes(row.id),
    pipeline: possible || tier > 0,
  };
}
export type Target = ReturnType<typeof target>;
export const byRank = (a: Target, b: Target) =>
  (a.rank ?? Infinity) - (b.rank ?? Infinity);
export function priority(a: Target, b: Target) {
  const status = { none: 0, unknown: 1, some: 2 };
  return (
    status[a.offer] - status[b.offer] ||
    Number(b.open) - Number(a.open) ||
    Number(b.quiet) - Number(a.quiet) ||
    Number(b.baylor !== null) - Number(a.baylor !== null) ||
    b.stars - a.stars ||
    b.tier - a.tier ||
    byRank(a, b)
  );
}
