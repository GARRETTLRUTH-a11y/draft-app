import test from "node:test";
import assert from "node:assert/strict";
import { initial } from "../components/hub/sample";
import {
  bettingReport,
  lockBonus,
  type BonusFeed,
  type BonusOrder,
} from "../lib/bonusBook";
import { genesisAvailableBankroll } from "../lib/pickLedger";
import { recordedSeries } from "../lib/gameDay";
import { GET, POST } from "../app/api/genesis/markets/route";
const member = { id: "123456789012345678", team: "Baylor" };
const base = { year: 2029, week: 4, team: member.team, stake: 10 };
const now = Date.parse("2029-10-10T01:00:00Z");
function fixture() {
  const room = structuredClone(initial);
  room.currentWeek = 4;
  const matches = room.genesisPicks!.matchups;
  for (const [i, m] of matches.entries()) {
    m.seasonWeek = 4;
    m.stage = "Week 3";
    if (i === 0) continue;
    m.watch = { since: now - 5000 };
    m.picks[member.id] = {
      discordUserId: member.id,
      discordUsername: "Baylor",
      team: "Baylor",
      side: "away",
      wager: 25,
      pickedAt: new Date(now - 2000).toISOString(),
    };
  }
  const feed = {
    board: {
      season: 2029,
      week: 3,
      fresh: true,
      teams: matches.flatMap((m) =>
        [m.awayTeam, m.homeTeam].map((name) => ({
          name,
          conference: "Big 12",
          games: [
            {
              week: 3,
              opponent: name === m.awayTeam ? m.homeTeam : m.awayTeam,
              kind: "PvP",
              played: m.status === "settled",
            },
          ],
        })),
      ),
    },
    watch: [{ name: "Jay Doe", player_key: 1, team_name: "LSU" }],
    history: [],
  } as unknown as BonusFeed;
  const report = bettingReport(room, member, feed, now);
  const order = { kind: "parlay" as const, ...base, legs: report.legs };
  return { room, matches, feed, report, order };
}
test("Bonus orders freeze sides without changing the singles wallet, one per week", () => {
  const { room, feed, order, report } = fixture();
  assert.equal(report.legs.length, 2);
  const before = genesisAvailableBankroll(room, member.id);
  const next = lockBonus(room, member, feed, order, now);
  assert.equal(genesisAvailableBankroll(next, member.id), before);
  assert.equal(bettingReport(next, member, feed).available, 490);
  assert.throws(() => lockBonus(next, member, feed, order, now));
  assert.equal(
    bettingReport(next, { ...member, id: "other" }, feed).graded.length,
    0,
  );
  assert.equal(
    bettingReport({ ...next, seasonYear: 2030 }, member, feed).available,
    500,
  );
});
test("Reject side and quote edits, duplicate legs, closed games, own games, wrong week, stale Dynasty and invalid stakes", () => {
  const { room, matches, feed, order } = fixture();
  const fail = (o: BonusOrder = order) =>
    assert.throws(() => lockBonus(room, member, feed, o, now));
  const [a, b] = order.legs;
  fail({ ...order, legs: [a, a] });
  fail({ ...order, legs: [a] });
  fail({ ...order, legs: [{ ...a, side: "home" }, b] });
  fail({ ...order, legs: [a, { ...b, points: 4 }] });
  for (const stake of [0, -1, 0.5, 101, Infinity]) fail({ ...order, stake });
  assert.throws(() =>
    lockBonus(
      room,
      { ...member, team: a.away },
      feed,
      { ...order, team: a.away },
      now,
    ),
  );
  fail({ ...order, week: 3 });
  feed.board.fresh = false;
  fail();
  feed.board.fresh = true;
  feed.board.teams[2].games[0].played = true;
  fail();
  feed.board.teams[2].games[0].played = false;
  matches[1].scheduledKickoffAt = new Date(now).toISOString();
  fail();
  matches[1].scheduledKickoffAt = undefined;
  matches[1].status = "locked";
  fail();
});
test("Regrade from corrected scores, drop void legs and refund a washed parlay", () => {
  const { room, matches, feed, order } = fixture();
  const next = lockBonus(room, member, feed, order, now);
  const get = () => bettingReport(next, member, feed, now);
  const [a, b] = matches.slice(1);
  for (const m of [a, b])
    Object.assign(m, {
      status: "settled",
      finalAwayScore: 35,
      finalHomeScore: 21,
      atsWinner: "away",
    });
  assert.equal(get().available, 530);
  a.finalAwayScore = 13;
  assert.equal(get().available, 490);
  a.status = "voided";
  assert.equal(get().available, 510);
  b.status = "voided";
  assert.equal(get().available, 500);
  assert.equal(get().graded[0].result, "void");
});
test("Fade, ATS, streak, profit and bounty use distinct, settled spread results", () => {
  const { room, feed, matches } = fixture();
  const a = matches[1];
  Object.assign(a, {
    awayLine: 7.5,
    status: "settled",
    finalAwayScore: 35,
    finalHomeScore: 21,
    atsWinner: "away",
  });
  a.picks = { ...a.picks, c: matches[0].picks.c, e: matches[0].picks.e };
  const report = bettingReport(room, member, feed, now);
  assert.equal(report.bonus, 25);
  assert.equal(report.available, 525);
  assert.equal(report.stats.streak, "W1");
  assert.equal(report.stats.net, 25);
  assert.equal(report.stats.roi, 100);
  assert.equal(report.standings.find((s) => s.school === a.awayTeam)?.wins, 1);
  assert.deepEqual(report.fade, { wins: 1, losses: 1, pushes: 0, even: 0 });
  a.finalAwayScore = 18;
  assert.equal(bettingReport(room, member, feed, now).bonus, 0);
  a.awayLine = 3;
  assert.equal(bettingReport(room, member, feed, now).fade.pushes, 1);
});
test("Futures exclude own team, lock once per category and require verified outcomes", () => {
  const { room, feed, report } = fixture();
  assert.ok(!report.options.some((o) => o.school === member.team));
  let next = room;
  for (const kind of ["national", "conference", "perfect", "heisman"]) {
    const id = report.options.find(
      (f) => f.kind === kind && f.school === "LSU",
    )!.id;
    const order = { ...base, kind: "future" as const, id };
    next = lockBonus(next, member, feed, order, now);
    assert.throws(() => lockBonus(next, member, feed, order, now));
  }
  const get = () => bettingReport(next, member, feed, now);
  assert.equal(get().held, 40);
  const team = { name: "LSU", team_key: 2 };
  feed.history = [
    {
      season: 2028,
      kind: "national_championship",
      title: "Title",
      team,
      conference: "Big 12",
    },
  ];
  assert.equal(get().held, 40);
  feed.history.push(
    {
      season: 2029,
      kind: "national_championship",
      title: "Title",
      team,
      conference: "Big 12",
    },
    {
      season: 2029,
      kind: "conference_championship",
      title: "Title",
      team: { name: "Texas", team_key: 4 },
      conference: "Big 12",
    },
    {
      season: 2029,
      kind: "award",
      title: "Heisman Trophy",
      name: "Jay Doe",
      team,
      conference: "Big 12",
    },
  );
  assert.equal(get().held, 10);
  assert.equal(get().available, 620);
  const t = feed.board.teams.find((s) => s.name === "LSU")!;
  t.games = Array.from({ length: 12 }, (_, week) => ({
    ...t.games[0],
    week,
    played: true,
    score: { won: true, us: 31, them: 10 },
  }));
  assert.equal(get().held, 10);
  next.currentWeek = 17;
  assert.equal(get().available, 680);
  t.games[0].score!.won = false;
  assert.equal(get().available, 620);
  feed.board.week = 6;
  assert.equal(
    bettingReport({ ...room, currentWeek: 7 }, member, feed, now).options
      .length,
    0,
  );
});
test("Series counts only prior unambiguous, dated PvP meetings", () => {
  const { room } = fixture();
  const g = {
    id: "a",
    sourceChannelId: "a",
    sourceMessageId: "one",
    gameType: "pvp" as const,
    seasonYear: 2029,
    stage: "Week 2",
    teamA: "Baylor",
    teamB: "LSU",
    scoreA: 33,
    scoreB: 20,
  };
  room.genesisHistory = {
    games: [
      g,
      g,
      { ...g, stage: "Week 3" },
      { ...g, seasonYear: 2028, gameType: "cpu" },
    ],
    messagesScanned: 0,
    lastSyncedAt: "",
    sourceCounts: {},
  };
  assert.equal(
    recordedSeries(room, "LSU", "Baylor", 3),
    "Recorded PvP series · LSU 0–1 Baylor",
  );
  room.genesisHistory.games.push({ ...g, scoreB: 45 });
  assert.equal(recordedSeries(room, "LSU", "Baylor", 3), null);
});
test("Member markets are inaccessible without authenticated access", async () => {
  for (const handler of [GET, POST]) {
    const r = await handler(
      new Request("https://example.test/api/genesis/markets"),
    );
    assert.ok([401, 404].includes(r.status));
  }
});
