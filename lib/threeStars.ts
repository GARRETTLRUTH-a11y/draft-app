import { teamKey } from "./dynasty";
import { cohort, type Scout } from "./scoutModel";
import type { WarData } from "./warRoom";

type Prospect = WarData["rows"][number];
// Compare the same schools across two adjacent, verified league snapshots.
// Don't infer zero from an unlisted team or a reset after a stage change.
export function rivalChange(r: Prospect, before?: Prospect) {
  if (
    !before ||
    before.id !== r.id ||
    before.name !== r.name ||
    before.stage !== r.stage
  )
    return;
  const previous = new Map(
    before.schools
      .filter((s) => teamKey(s.name) !== "baylor")
      .map((s) => [teamKey(s.name), s.influence]),
  );
  const gains: number[] = [];
  for (const s of r.schools) {
    if (teamKey(s.name) === "baylor") continue;
    const prev = previous.get(teamKey(s.name));
    if (!s.name || s.influence == null || prev == null || s.influence < prev)
      return;
    gains.push(s.influence - prev);
  }
  if (gains.length && gains.length === previous.size)
    return {
      active: gains.filter((x) => x > 0).length,
      peak: Math.max(...gains),
    };
}

function focus(r: Scout) {
  const a = r.archetype || "";
  const p =
    r.pos === "ATH"
      ? /lurker|backer/i.test(a)
        ? "LB"
        : /dual threat|creator|pocket|field general/i.test(a)
          ? "QB"
          : /rusher|edge/i.test(a)
            ? "DE"
            : /receiver|route|contested|speedster/i.test(a)
              ? "WR"
              : /man to man|zone|hybrid/i.test(a)
                ? "CB"
                : /power back|bruiser|elusive|contact seeker/i.test(a)
                  ? "HB"
                  : r.pos
      : r.pos;
  if (p === "QB")
    return /runner|creator|dual/i.test(a)
      ? "Speed, throw power and accuracy on the move"
      : "Throw power, medium accuracy and throw under pressure";
  if (p === "HB" || p === "RB")
    return /contact|bruiser|power/i.test(a)
      ? "Acceleration, break tackle, trucking and carrying"
      : /receiver|backfield threat/i.test(a)
        ? "Speed, catching and carrying"
        : "Acceleration, change of direction, speed and carrying";
  if (p === "TE")
    return /block/i.test(a)
      ? "Strength, run blocking and impact blocking"
      : "Speed, catching, catch in traffic and acceleration";
  if (p === "FB") return "Lead blocking, strength and carrying";
  if (p === "WR")
    return /contested|possession|physical/i.test(a)
      ? "Release, catching in traffic, jumping and speed"
      : "Speed, acceleration, catching and route running";
  if (/^(LT|RT|C|LG|RG|OT|OG|IOL)$/.test(p))
    return /pass/i.test(a)
      ? "Pass block finesse, pass block power, agility and strength"
      : "Strength, run blocking, pass blocking and agility";
  if (/^(LEDG|REDG|LE|RE|DE|LDE|RDE|EDGE|DT|NT)$/.test(p))
    return /power|stopper|setter/i.test(a)
      ? "Strength, block shedding, power moves and tackling"
      : "Acceleration, block shedding, finesse moves and strength";
  if (/^(SAM|MIKE|WILL|LB|MLB|OLB|ILB)$/.test(p))
    return "Speed, acceleration, zone coverage and tackling";
  if (p === "CB")
    return /zone/i.test(a)
      ? "Zone coverage, speed, acceleration and change of direction"
      : "Speed, man coverage, acceleration and press";
  if (/^(SS|FS|S)$/.test(p))
    return "Speed, zone coverage, hit power and tackling";
  if (p === "K" || p === "P") return "Kick power and kick accuracy";
  return "Speed, acceleration, agility and strength to identify a position fit";
}

function analyze(r: Scout, d: WarData) {
  const rivals = r.schools.filter((s) => teamKey(s.name) !== "baylor");
  const complete =
    rivals.length > 0 && rivals.every((s) => s.name && s.influence != null);
  const high = complete ? Math.max(...rivals.map((x) => x.influence!)) : null;
  const users =
    complete &&
    d.intel?.users.length &&
    !d.intel.warnings.includes("User teams unavailable")
      ? r.userSchools.map((s) => s.name)
      : null;
  const movement = d.intel?.changes?.[r.id];
  const knownQuiet = movement?.active === 0;
  const saving =
    r.ask && r.value ? Math.round(100 * (1 - r.ask / r.value.median)) : null;
  const depth = r.depth;
  const need = depth?.gap
    ? Math.min(17, 10 + 3 * depth.gap)
    : depth?.starters
      ? Math.min(8, 2 + depth.starters * 2)
      : 0;
  // Opportunity to learn something useful per scout. No national-rank or
  // purported hidden-OVR signal. Compare totals when weekly gains are copies.
  const points =
    (r.tier ? 14 + 3 * r.tier : r.possible ? 10 : 0) +
    (users ? (users.length === 0 ? 18 : users.length === 1 ? 4 : -8) : 0) +
    (high === null ? -18 : Math.max(-15, 24 - high / 5)) +
    (knownQuiet ? 8 : movement ? -Math.min(9, movement.peak / 10) : 0) +
    (r.gap != null ? Math.max(-20, 13 - Math.abs(r.gap) / 4) : 0) +
    (r.offer === "none" ? 15 : r.offer === "some" ? -4 : 0) +
    need +
    Math.max(-6, Math.min(11, (saving ?? 0) / 5)) +
    (r.favorable ? 6 : 0) +
    Math.min(9, Math.max(-9, r.talent - 54)) +
    (r.flags.length ? 2 : 0);
  return { r, points, high, users, movement, saving };
}
type Candidate = ReturnType<typeof analyze>;
function describe(c: Candidate, other: Candidate[]) {
  const { r, high, users, movement, saving } = c;
  const {
    id,
    name,
    rank,
    positionRank,
    pos,
    home,
    state,
    stage,
    baylor,
    gap,
    archetype,
    ask,
    depth,
  } = r;
  const named = r.schools.map((s) => ({
    name: s.name,
    influence: s.influence,
  }));
  const fit = r.tier
    ? r.region + " · T" + r.tier
    : r.possible
      ? state + " region unconfirmed"
      : "Outside pipelines";
  const lead =
    high == null ? "Rival influence incomplete" : r.leader + " " + high;
  const standing = baylor
    ? "Baylor #" +
      baylor +
      (gap == null
        ? ""
        : gap === 0
          ? " · tied"
          : gap > 0
            ? " · " + gap + " behind"
            : " · " + -gap + " ahead")
    : "Baylor unlisted";
  const race = lead + " · " + standing;
  const pressure =
    users === null
      ? "User competition unknown"
      : users.length
        ? users.join(", ") + " listed"
        : "No other Genesis coach listed";
  const team = depth
    ? depth.pos +
      " · " +
      depth.remaining +
      " returning, " +
      depth.incoming +
      " committed. " +
      (depth.gap
        ? "Projected shortage of " + depth.gap + "."
        : depth.starters
          ? depth.starters +
            " projected starter" +
            (depth.starters === 1 ? "" : "s") +
            " leaving."
          : "Depth target met.")
    : "No separate depth forecast for " + pos + ".";
  const matching = other.find(
    (x) => x.r.id !== id && cohort(x.r) === cohort(r),
  );
  const grade = /playing time/i.test(r.deal) ? r.card.pt : r.pitch?.ours;
  const deal = r.deal
    ? r.deal +
      " · " +
      (grade
        ? "Baylor " +
          grade +
          (r.edge != null && !/playing time/i.test(r.deal)
            ? r.edge > 0
              ? " ahead of graded rivals"
              : r.edge === 0
                ? " tied for best grade"
                : " behind the best grade"
            : "")
        : "Check the grade in-game")
    : "No reported dealbreaker";
  const price =
    ask == null
      ? "NIL ask unknown"
      : ask +
        " NIL" +
        (saving == null
          ? " · No peer comparison"
          : " · " +
            (saving === 0
              ? "At"
              : Math.abs(saving) + "% " + (saving > 0 ? "below" : "above")) +
            " peer median of " +
            r.value!.median);
  const offer =
    r.offer === "none"
      ? "You verified zero offers this week."
      : r.offer === "some"
        ? "You recorded competing offers this week."
        : "Confirm offers on the console.";
  const rationale = [
    r.offer === "none" ? "Zero offers verified" : null,
    gap != null && Math.abs(gap) <= 15
      ? gap === 0
        ? "Tied for first"
        : gap > 0
          ? "Only " + gap + " back"
          : "Narrow lead"
      : null,
    depth?.gap ? depth.pos + " short " + depth.gap : null,
    r.flags[0],
    saving != null && saving >= 15 ? saving + "% below peer NIL" : null,
    r.tier >= 3 ? "Tier " + r.tier + " pipeline" : null,
    r.favorable && grade ? r.deal + " " + grade : null,
    movement?.active === 0 ? "No rival growth" : null,
    depth?.starters
      ? depth.starters +
        " departing " +
        depth.pos +
        " starter" +
        (depth.starters === 1 ? "" : "s")
      : null,
    users?.length === 0 ? "No user rivals listed" : null,
    high != null ? "Strongest rival at " + high : null,
    r.tier ? "Pipeline fit" : r.possible ? "Verify region" : null,
  ].filter(Boolean);
  const reason = rationale.slice(0, 2).join(" · ") || "Check the race in-game";
  return {
    id,
    name,
    rank,
    positionRank,
    pos,
    home,
    state,
    stage,
    archetype,
    height: r.height,
    weight: r.weight,
    ask,
    fit,
    standing,
    race,
    pressure,
    users: users?.length ?? null,
    team,
    deal,
    price,
    offer,
    reason,
    schools: named,
    flags: r.flags,
    focus: focus(r),
    movement,
    compare: matching?.r.name,
    acquisition: r.acquisition,
    talent: r.talent,
    value: r.valueScore,
  };
}

export function threeStars(rows: Scout[], d: WarData) {
  if (d.stale) return;
  const pool = rows.filter(
    (r) => r.stars === 3 && r.yearType === "HS" && r.reachable,
  );
  const candidates = pool
    .filter(
      (r) => !r.check && !r.card.tag && r.card.offer !== "Already offered",
    )
    .map((r) => analyze(r, d));
  const protectedLead = (c: Candidate) =>
    c.r.baylor === 1 && c.r.gap != null && c.r.gap <= -100;
  const priority = (c: Candidate) =>
    c.r.pipeline && c.high != null ? 2 : c.high != null ? 1 : 0;
  // Prefer pipeline leads with known competition. Break up position clusters
  // while allowing a like-for-like comparison at the same position.
  const picks: Candidate[] = [];
  const remaining = candidates.filter((c) => !protectedLead(c));
  const positions = new Map<string, number>();
  const adjusted = (c: Candidate) =>
    c.points - 12 * (positions.get(c.r.pos) || 0);
  while (picks.length < 10 && remaining.length) {
    remaining.sort(
      (a, b) =>
        priority(b) - priority(a) ||
        adjusted(b) - adjusted(a) ||
        a.r.id - b.r.id,
    );
    const c = remaining.shift()!;
    picks.push(c);
    positions.set(c.r.pos, 1 + (positions.get(c.r.pos) || 0));
  }
  return {
    year: d.year,
    week: d.week,
    label: d.label,
    period: d.period,
    pool: pool.length,
    pipelines: pool.filter((r) => r.pipeline).length,
    picks: picks.map((c) => describe(c, picks)),
    protect: candidates
      .filter(protectedLead)
      .sort((a, b) => a.r.gap! - b.r.gap!)
      .slice(0, 4)
      .map(({ r }) => ({
        id: r.id,
        name: r.name,
        pos: r.pos,
        lead: -r.gap!,
        rival: r.leader,
      })),
    needs:
      d.intel?.depth
        .filter((g) => g.gap > 0)
        .map((g) => ({ pos: g.pos, gap: g.gap })) || [],
  };
}
export type WeeklyThree = NonNullable<ReturnType<typeof threeStars>>;
