import test from "node:test";
import assert from "node:assert/strict";
import { initial } from "../components/hub/sample";
import {
  features,
  currentNews,
  teamProfile,
  teamFinal,
} from "../lib/playerDashboard";
import { trophyCase, type LegacyFeed } from "../lib/legacy";
import { headlines, type NewsFeed } from "../lib/newsroom";
import type { Center } from "../lib/recruiting";

const room = {
  ...initial,
  seasonYear: 2029,
  currentWeek: 4,
  teamConferenceOverrides: { UNC: "SEC" },
};
const coach = {
  ...initial.players[0],
  name: "Sam",
  team: "UNC",
  overallRating: 84,
};
function weekly() {
  return {
    season: 2029,
    week: 3,
    fresh: true,
    issues: { involvedGenesis: 0 },
    mismatches: 0,
    rankings: [
      {
        name: "North Carolina",
        rank: 1,
        change: 2,
        standing: { wins: 2, losses: 1 },
        pvpWins: 0,
        pvpLosses: 0,
        overall: 87,
      },
    ],
    highlight: {
      away: "Georgia Tech",
      home: "Michigan State",
      neutral: false,
      score: null,
    },
    upsets: [
      {
        week: 1,
        away: { name: "Baylor", score: 23 },
        home: { name: "SMU", score: 21 },
      },
      {
        week: 2,
        away: { name: "SMU", score: 17 },
        home: { name: "LSU", score: 24 },
      },
    ],
    recruiting: {
      schools: [{ name: "North Carolina", rank: 24, commits: 0 }],
      recent: [{ label: "Flip", headline: "New commitment", detail: "4★ WR" }],
      commits: [],
      battles: [],
    },
  } as unknown as NewsFeed;
}
test("The dashboard uses the league week, active school, overrides and official record", () => {
  const feed = weekly();
  assert.equal(currentNews(feed, room), feed);
  const me = teamProfile(room, coach, feed)!;
  assert.deepEqual(
    [
      me.record,
      me.pvp,
      me.rank,
      me.rating,
      me.classRank,
      me.commits,
      me.conference,
    ],
    ["2–1", "0–0", 1, 87, 24, 0, "SEC"],
  );
  assert.equal(teamProfile(room, undefined, feed), null);
  for (const change of [
    { fresh: false },
    { season: 2028 },
    { week: 4 },
    { week: 2 },
  ]) {
    const news = currentNews({ ...feed, ...change }, room);
    assert.equal(news, null);
    const partial = teamProfile(room, coach, news)!;
    assert.deepEqual(
      [partial.record, partial.pvp, partial.rating, partial.classRank],
      [null, null, 84, null],
    );
  }
});
test("Unreconciled rankings never drive a headline or PvP record", () => {
  const feed = weekly();
  for (const incomplete of [
    { ...feed, mismatches: 1 },
    { ...feed, issues: { ...feed.issues, involvedGenesis: 1 } },
  ]) {
    const me = teamProfile(room, coach, incomplete)!;
    assert.equal(me.pvp, null);
    assert.equal(me.rank, null);
    assert.equal(me.record, "2–1");
    assert.equal(
      features(incomplete).some((f) => f.label === "Power rankings"),
      false,
    );
  }
});
test("Highlights use this week's game and current or last week's upsets with the winner first", () => {
  const feed = weekly();
  const slides = features(feed);
  assert.equal(slides[0].href, "/gameday?school=Georgia%20Tech");
  assert.equal(slides[1].title, "LSU shocks SMU");
  assert.equal(slides[1].detail, "Final · LSU 24–17 SMU");
  assert.equal(slides[2].href, "/recruiting#updates");
  assert.ok(slides.some((s) => s.title === "North Carolina leads Genesis"));
  assert.deepEqual(
    features(null).map((s) => s.href),
    ["/sportscenter", "/awards"],
  );
});
test("Class ranks include the full user field and omit older class snapshots and CPUs", () => {
  const board = {
    news: [],
    rows: [],
    fresh: true,
    season: 2029,
    week: "Week 3",
    classWeek: "2029 Week 3",
    ranks: [
      { name: "UNC", rank: 24, commits: 0, genesis: true },
      { name: "CPU", rank: 2, genesis: false },
    ],
  } as unknown as Center;
  assert.deepEqual(headlines(board).schools, [
    { name: "UNC", rank: 24, commits: 0 },
  ]);
  for (const change of [
    { fresh: false },
    { classWeek: "Week 2" },
    { week: "Preseason", classWeek: "Preseason" },
  ]) {
    assert.deepEqual(headlines({ ...board, ...change }).schools, []);
  }
});
test("The trophy case follows the coach across jobs and excludes unassigned and inherited titles", () => {
  const history = {
    season: 2029,
    fresh: true,
    missing: [],
    honorsAvailable: true,
    hall: [],
    games: [],
    coaches: [
      { name: "Sam", current: "UNC" },
      { name: "Other", current: "LSU" },
    ],
    trophies: [
      {
        id: "first",
        coach: "Sam",
        year: 2027,
        winner: "Colorado",
        national: true,
        loser: "Texas",
        score: "21–7",
        evidence: ["private"],
      },
      { id: "second", coach: "Other", winner: "UNC", national: true },
      { id: "third", coach: null, winner: "UNC", national: false },
      {
        id: "fourth",
        coach: "Sam",
        winner: "UNC",
        national: false,
        year: 2028,
        conference: "ACC",
      },
    ],
  } as unknown as LegacyFeed;
  const data = trophyCase(history, "Sam", "UNC")!;
  assert.deepEqual(
    data.titles.map((t) => [t.winner, t.national]),
    [
      ["Colorado", true],
      ["UNC", false],
    ],
  );
  assert.ok(!("evidence" in data.titles[0]));
  assert.equal(data.partial, false);
  assert.equal(trophyCase(history, "Sam", "LSU"), null);
  assert.equal(trophyCase(history, "Other", "UNC"), null);
  assert.equal(
    trophyCase({ ...history, honorsAvailable: false }, "Sam", "UNC")?.partial,
    true,
  );
});

test("Personal results show the coach’s score first at either venue", () => {
  assert.deepEqual(teamFinal("14–21", false), {
    result: "Win",
    score: "21–14",
  });
  assert.deepEqual(teamFinal("14-21", true), {
    result: "Loss",
    score: "14–21",
  });
  assert.equal(teamFinal(null, false), null);
});
