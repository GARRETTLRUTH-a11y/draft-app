import { test } from "node:test";
import assert from "node:assert/strict";
import type {
  Recruit,
  LeagueResponse,
  RecruitsResponse,
  RecruitEvent,
  RosterPlayer,
} from "cfb27-dynasty";
import { assess, actionPlan, rosterNeeds, type Intel } from "../lib/warIntel";
import { blankNotes, nationalBoard, type WarData } from "../lib/warRoom";
import { readWar, reopenings } from "../lib/readWar";
import type { SeasonData } from "../lib/season";
import { privatePath, reportPath } from "../lib/warWeekly";
const period = { season: 2029, id: 27, season_text: "Week 4" };
const v = { league_id: 123, data_version: 10 };
const league = {
  ...v,
  data: { current_period: period, league_id: 123 },
} as LeagueResponse;
const school = (
  name: string,
  influence: number,
  influence_this_week?: number,
) => ({ name, influence, influence_this_week });
const prospect = {
  name: "Test",
  position: "QB",
  archetype: "Scrambler",
  prospect_key: 1,
  national_rank: 50,
  state: "LA",
  stage: "Open",
  committed: false,
  signed: false,
  transfer: false,
  stars: 4,
  desired_nil: 50,
  dealbreaker: "",
  top_schools: [school("Texas", 120, 5), school("Baylor", 90, 20)],
} as Recruit;
const feed = (...changes: Partial<Recruit>[]) =>
  ({
    ...v,
    period,
    data: changes.map((p, i) => ({
      ...prospect,
      prospect_key: i + 1,
      national_rank: 50 + i,
      ...p,
    })),
  }) as RecruitsResponse;
function board(...changes: Partial<Recruit>[]) {
  const intel: Intel = {
    depth: [],
    users: ["texas"],
    previous: {},
    reopened: {},
    warnings: [],
    grades: {},
    synced: "",
  };
  return {
    year: 2029,
    week: 5,
    period: 27,
    label: "Week 4",
    current: "Week 4",
    stale: false,
    revision: 0,
    rows: nationalBoard(league, feed(...changes), 2029),
    notes: blankNotes(),
    intel,
  } satisfies WarData;
}
test("Momentum and catch-up use all listed schools and reject incomplete or uncatchable races", () => {
  const [a] = assess(board({}));
  assert.equal(a.pace, 15);
  assert.equal(a.gap, 30);
  assert.equal(a.eta, 2);
  assert.ok(a.chase);
  for (const third of [
    school("OSU", 89, 30),
    school("OSU", 100, 20),
    school("OSU", 102),
  ]) {
    const [r] = assess(
      board({ top_schools: [...prospect.top_schools, third] }),
    );
    assert.equal(r.eta, null);
    assert.equal(r.chase, false);
  }
  const [missing] = assess(board({ top_schools: [school("Texas", 120, 0)] }));
  assert.equal(missing.pace, null);
  assert.equal(missing.gap, null);
  assert.equal(missing.eta, null);
});
test("Falling behind versus protecting a lead, one warning per recruit", () => {
  const d = board(
    { top_schools: [school("Texas", 120, 40), school("Baylor", 90, 20)] },
    { top_schools: [school("Baylor", 130, 12), school("Texas", 119, 38)] },
  );
  assert.equal(assess(d).find((r) => r.id === 1)?.cut, false);
  d.intel.previous[1] = 10;
  const result = assess(d),
    plan = actionPlan(result);
  assert.ok(result.find((r) => r.id === 1)?.cut);
  assert.ok(result.find((r) => r.id === 2)?.protect);
  assert.deepEqual(
    plan.map((a) => a.title),
    ["Protect", "Reassess"],
  );
  assert.equal(new Set(plan.map((a) => a.id)).size, plan.length);
});
test("Hidden prospects require usable competition data, a pipeline, and a favorable known dealbreaker", () => {
  const d = board({ dealbreaker: "Coach Stability" });
  assert.equal(assess(d)[0].hidden, false);
  d.intel.grades[1] = { ours: "A", rivals: { Texas: "B+" } };
  const [r] = assess(d);
  assert.ok(r.hidden);
  assert.ok(r.edge! > 0);
  assert.deepEqual(
    r.userSchools.map((s) => s.name),
    ["Texas"],
  );
  assert.equal(
    Object.values(r.parts).reduce((a, b) => a + b, 0),
    r.score,
  );
  assert.ok(r.score >= 0 && r.score <= 100);
  d.intel.grades[1].ours = "C";
  assert.equal(assess(d)[0].hidden, false);
  assert.equal(assess(board({ state: "MA" }))[0].hidden, false);
  assert.equal(assess(board({ top_schools: [] }))[0].hidden, false);
  assert.equal(assess({ ...d, stale: true })[0].chase, false);
});
test("NIL uses rank neighbors, same stars and unit, omitting missing asks", () => {
  const d = board(
    {},
    ...Array.from({ length: 8 }, () => ({ desired_nil: 100 })),
    { desired_nil: 2 },
    { desired_nil: 2, stars: 5 },
    { desired_nil: 0 },
    { position: "TE", desired_nil: 1 },
  );
  const r = assess(d).find((x) => x.id === 1)!;
  assert.deepEqual(r.value, { median: 100, peers: 8, group: "QB", saving: 50 });
  assert.ok(r.bargain);
  assert.equal(
    assess(board({}, { desired_nil: 90 }, { desired_nil: 110 }))[0].value,
    null,
  );
  assert.equal(assess(d).find((r) => r.id === 12)?.bargain, false);
});
test("Decommitments require the newest change and a currently available player", () => {
  const d = board({}, {}, {});
  const event = {
    prospect_key: 1,
    kind: "decommit",
    period_id: 27,
    season_text: "Week 4",
    previous_school: "SMU",
  } as RecruitEvent;
  const list = reopenings(
    [
      event,
      { ...event, prospect_key: 2, kind: "commit" },
      { ...event, prospect_key: 2 },
      { ...event, prospect_key: 3, period_id: 12 },
      { ...event, prospect_key: 4 },
    ],
    d,
    (s) => s,
  );
  assert.equal(list[1].fresh, true);
  assert.equal(list[1].from, "SMU");
  assert.equal(list[2], undefined);
  assert.equal(list[3].fresh, false);
  assert.equal(list[4], undefined);
});
test("Roster estimates returning talent, graduating starters, incoming players and redshirts", () => {
  const roster = [
    { position: "QB", overall: 90, class_year: "SR" },
    { position: "QB", overall: 73, class_year: "SR", redshirt: "CU" },
  ] as RosterPlayer[];
  const q = rosterNeeds(roster, []).find((x) => x.pos === "QB")!;
  assert.equal(q.remaining, 1);
  assert.equal(q.starters, 1);
  assert.equal(q.gap, 1);
  assert.equal(q.drop, 17);
  assert.equal(
    rosterNeeds(roster, [prospect]).find((x) => x.pos === "QB")!.gap,
    0,
  );
  assert.deepEqual(rosterNeeds([], []), []);
});
test("Owner reports are isolated by account, room week and season, outside notes", () => {
  const a = privatePath(123, "owner", 2029);
  assert.notEqual(reportPath(a, 5), reportPath(a, 6));
  assert.ok(!reportPath(a, 5).startsWith(a + "/"));
  assert.notEqual(a, privatePath(123, "other", 2029));
  assert.notEqual(a, privatePath(123, "owner", 2030));
});
test("Feed joins honor the calendar and exclude autopilot opponents, late rosters and foreign events", async () => {
  const sample = feed({ dealbreaker: "Coach Stability" });
  const cal = {
    league,
    label: (s: string) => s,
    members: {
      ...v,
      period,
      data: ["Baylor", "Texas", "Houston", "SMU"].map((team_name, i) => ({
        team_name,
        user_id: i + 5,
        team_key: i + 1,
        auto_pilot: i === 3 ? "On" : "Off",
      })),
    },
  };
  const grades = {
    ...v,
    period,
    data: [
      {
        grade: "Coach Stability",
        rows: [
          { team_key: 1, name: "Baylor", letter: "A" },
          { team_key: 2, name: "Texas", letter: "C" },
        ],
      },
    ],
  };
  const source = {
    league,
    calendar: async () => cal,
    api: {
      listRecruits: async ({ period: p }: { period?: string }) =>
        p ? { ...sample, period: { ...period, id: 11 } } : sample,
      listPeriods: async () => ({
        ...v,
        data: [{ ...period, id: 11, season_text: "Week 3" }],
      }),
      listSchoolGrades: async () => grades,
      listPlayingStyleGrades: async () => ({ ...grades, data: [] }),
      listProPotentialGrades: async () => ({ ...grades, data: [] }),
      listRosters: async () => ({
        ...v,
        season: 2028,
        data: [{ team_key: 1, position: "QB" }],
      }),
      listRecruitCommits: async () => ({
        ...v,
        league_id: 99,
        season: 2029,
        data: [{ prospect_key: 1, kind: "decommit", period_id: 27 }],
      }),
    },
  } as unknown as Parameters<typeof readWar>[0];
  const room = {
    seasonYear: 2029,
    currentWeek: 5,
    players: cal.members.data.map((m) => ({ team: m.team_name })),
    cpuTerms: [{ season: 2029, team: "Houston", from: 3 }],
  } as SeasonData;
  const d = await readWar(source, room);
  assert.deepEqual(d.intel?.users, ["texas"]);
  assert.deepEqual(d.intel?.reopened, {});
  assert.equal(d.intel?.depth.length, 0);
  assert.equal(d.intel?.previous[1], 30);
  assert.equal(d.intel?.grades[1].ours, "A");
  assert.equal(d.intel?.grades[1].rivals.Texas, "C");
  assert.equal(
    (await readWar(source, { ...room, currentWeek: 6 })).stale,
    true,
  );
});

import { evaluate, visit, suggest, nilEstimate, sell } from "../lib/scoutModel";
import { parseCard, validCard, emptyCard } from "../lib/scoutCard";
import { updateLog, freshmen } from "../lib/scoutLog";
function three(): WarData {
  const d: WarData = board();
  d.rows = nationalBoard(
    league,
    feed(
      ...Array.from({ length: 10 }, (_, i) => ({
        stars: 3,
        class: "HS",
        position: "CB",
        archetype: "Boundary",
        height: i === 0 ? 79 : 72,
        national_rank: 550 + i * 20,
        top_schools: [school("Baylor", 90, 6), school("Texas", 65, 0)],
      })),
      { stars: 4, class: "HS", national_rank: 33 },
      { stars: 3, transfer: true },
    ),
    2029,
    true,
  );
  return d;
}
test("Scout rankings separate player signals from race, costs and national rank", () => {
  const d = three();
  const before = evaluate(assess(d), d);
  assert.equal(before.length, 11);
  assert.equal(before.filter((r) => r.watch).length, 1);
  const first = before.find((r) => r.id === 1)!;
  assert.ok(first.overlooked && first.instant && !first.ready);
  assert.ok(first.flags.includes("Top 10% height"));
  assert.equal(
    new Set(before.filter((r) => r.stars === 3).map((r) => r.talent)).size,
    1,
  );
  d.notes.cards = {
    1: {
      ...emptyCard(),
      pt: "A",
      tag: "Gem",
      ratings: { SPD: 90 },
      offer: "First offer available",
      bid: 50,
    },
    2: { ...emptyCard(), pt: "C" },
    3: { ...emptyCard(), hours: 90 },
  };
  const after = evaluate(assess(d), d);
  const improved = after.find((r) => r.id === 1)!;
  assert.ok(
    improved.ready &&
      improved.talent > first.talent &&
      improved.comparison === 10,
  );
  assert.ok(improved.flags.some((v) => v.includes("exceeds base")));
  assert.equal(improved.acquisition, first.acquisition);
  const expensive = after.find((r) => r.id === 3)!;
  assert.equal(expensive.talent, first.talent);
  assert.ok(expensive.valueScore < first.valueScore);
  assert.equal(
    evaluate(assess(d), { ...d, stale: true }).some((r) => r.instant),
    false,
  );
});
test("Stage cutoff uses the moving third rival and visit costs respect the position threshold", () => {
  const d = board(
    {
      stage: "Top 5",
      top_schools: [
        school("Texas", 150, 7),
        school("LSU", 120, 5),
        school("Baylor", 100, 5),
        school("Auburn", 95, 20),
      ],
    },
    { stage: "Top 5", position: "WR" },
    { stage: "Top 5", position: "CB" },
  );
  const rows = evaluate(assess(d), d);
  const qb = rows.find((x) => x.id === 1)!;
  assert.ok(qb.alert?.risk);
  assert.match(qb.alert!.text, /5 → -10/);
  assert.deepEqual(
    suggest(qb, rows).map((x) => x.pos),
    ["QB", "WR"],
  );
  assert.deepEqual(visit(["QB", "WR", "WR", "WR"]), [15, 5, 5, 5]);
  assert.deepEqual(visit(["CB", "CB", "CB"]), [-5, -5, -5]);
  assert.deepEqual(visit(["QB", "QB"]), [-5, -5]);
});
test("NIL and pitch comparisons include low asks, pipeline and mismatch penalties", () => {
  assert.equal(nilEstimate(100, 140), 25);
  assert.equal(nilEstimate(10, 12), 9);
  assert.equal(nilEstimate(100, 90), -10);
  assert.equal(nilEstimate(100, 40), null);
  assert.equal(sell(emptyCard(), 0), null);
  const c = {
    ...emptyCard(),
    grades: ["A+", "A+", "A+"],
    interests: ["A", "B", "C"],
  };
  assert.equal(sell(c, 5), 106);
  assert.equal(sell({ ...c, red: 1 }, 5), 66);
});
test("Scanner requires reviewable structured input and excludes raw images", () => {
  const c = {
    ...emptyCard(),
    ...parseCard("Speed 96\nACC 91\nPlaying Time B+\nGem\nAbilities: Takeoff"),
  };
  assert.deepEqual(c.ratings, { SPD: 96, ACC: 91 });
  assert.equal(c.abilities, "Takeoff");
  assert.equal(c.tag, "Gem");
  assert.equal(c.pt, "B+");
  assert.ok(validCard(c));
  assert.ok(!validCard({ ...c, ratings: { SPD: 102 } }));
  assert.ok(!validCard({ ...c, ratings: { unknown: 50 } }));
  assert.ok(!validCard(Object.assign(c, { image: "private" })));
});
test("Private forecasts freeze at signing and only unambiguous freshmen get OVR", () => {
  const d = three(),
    rows = evaluate(assess(d), d);
  const log = updateLog({}, rows, d);
  d.signedResults = { 1: { name: "Test", dev: "Star", school: "Baylor" } };
  const signed = updateLog(log, [], d);
  assert.equal(signed[1].dev, "Star");
  const p = { name: "Test", pos: "CB", ovr: 77, dev: "Star" };
  assert.equal(freshmen(signed, [p, p])[1].ovr, undefined);
  assert.equal(freshmen(signed, [p])[1].ovr, 77);
  assert.equal(updateLog(log, [], { ...d, stale: true })[1].dev, undefined);
});

import { threeStars, rivalChange } from "../lib/threeStars";
const weeklyPicks = (d: WarData) => threeStars(evaluate(assess(d), d), d);
test("Weekly scouts prefer light competition in pipelines and cap the list at ten with reasons", () => {
  const d = three();
  const cb = d.rows[1];
  d.rows.push({
    ...cb,
    id: 100,
    state: "CT",
    schools: cb.schools.map((s) => ({
      ...s,
      name: s.name === "Texas" ? "Ohio" : s.name,
    })),
  });
  d.rows.push({
    ...cb,
    id: 101,
    state: "TX",
    name: "Athlete",
    home: "Waco",
    pos: "ATH",
    archetype: "Lurker",
    schools: cb.schools.map((s) => ({
      ...s,
      name: s.name === "Texas" ? "Ohio" : s.name,
    })),
  });
  const report = weeklyPicks(d)!;
  assert.equal(report.pool, 12);
  assert.equal(report.pipelines, 11);
  assert.equal(report.picks.length, 10);
  assert.ok(
    report.picks.every(
      (p) =>
        p.id !== 100 &&
        p.id !== 11 &&
        p.focus &&
        p.reason &&
        p.price &&
        p.offer,
    ),
  );
  const first = report.picks[0];
  assert.equal(first.id, 101);
  assert.match(first.fit, /unconfirmed/);
  assert.match(first.focus, /zone coverage/);
  assert.equal(first.users, 0);
  assert.match(first.offer, /Confirm/);
  assert.deepEqual(weeklyPicks(d), report);
  assert.equal(weeklyPicks({ ...d, stale: true }), undefined);
});
test("The live list replaces graded, offered and inaccessible prospects and separates dominant leads", () => {
  const d = three();
  const opening = weeklyPicks(d)!;
  d.notes.cards = {
    1: { ...emptyCard(), tag: "Normal" },
    2: { ...emptyCard(), offer: "Already offered" },
    3: { ...emptyCard(), tag: "Bust" },
    4: { ...emptyCard(), tag: "Gem" },
  };
  d.rows[4].schools[0].influence = 180;
  Object.assign(d.rows[5], { open: false, baylor: null, schools: [] });
  d.rows[6].schools = [];
  d.notes.offers[8] = { period: d.period, week: d.week, status: "none" };
  d.rows[8].deal = "Playing Time";
  d.notes.cards[9] = { ...emptyCard(), pt: "F" };
  const report = weeklyPicks(d)!;
  assert.deepEqual(
    report.protect.map((r) => r.id),
    [5],
  );
  assert.deepEqual(
    report.picks.map((p) => p.id),
    [8, 10, 7],
  );
  assert.match(report.picks[0].offer, /verified zero/);
  assert.equal(report.picks[2].users, null);
  assert.equal(opening.picks.length, 10);
  d.intel!.users = [];
  assert.ok(weeklyPicks(d)!.picks.every((p) => p.users === null));
});
test("Compare rival totals across the same stage and schools without trusting copied weekly totals", () => {
  const r = three().rows[0];
  const before = structuredClone(r);
  r.schools[1].gain = r.schools[1].influence;
  assert.deepEqual(rivalChange(r, before), { active: 0, peak: 0 });
  before.schools[1].influence = 55;
  assert.deepEqual(rivalChange(r, before), { active: 1, peak: 10 });
  assert.equal(rivalChange(r, { ...before, stage: "Top 5" }), undefined);
  assert.equal(rivalChange(r, { ...before, id: 300 }), undefined);
  assert.equal(rivalChange(r, { ...before, schools: [] }), undefined);
  before.schools[1].influence = 77;
  assert.equal(rivalChange(r, before), undefined);
});
