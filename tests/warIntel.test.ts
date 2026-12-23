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
