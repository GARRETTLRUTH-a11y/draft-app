import test from "node:test";
import assert from "node:assert/strict";
import { initial } from "../components/hub/sample";
import {
  scheduleAudit,
  waitingCoaches,
  statusCheck,
  observe,
  accountability,
  type Snapshot,
} from "../lib/leagueOps";
import { targetedMessage } from "../lib/opsDelivery";
import { streamLink, featuredStreams } from "../lib/broadcast";
import { depth, fit, concern } from "../lib/scouting";
import { advanceWatch } from "../lib/pvpWatch";
import { suggest, vote } from "../lib/kickoff";
import { modeTab } from "../lib/dashboardMode";
import {
  GET as operations,
  POST as operation,
} from "../app/api/genesis/operations/route";
import { GET as insights } from "../app/api/genesis/insights/route";
import {
  GET as targets,
  PUT as saveTargets,
} from "../app/api/genesis/watchlist/route";

test("schedule audit counts only actual human opponents and flags rematches and double bookings", () => {
  const room = structuredClone(initial);
  room.cpuTerms = [{ team: "Houston", season: 2029, from: 1 }];
  const games = [
    [2, "Houston"],
    [3, "LSU"],
    [3, "LSU"],
    [4, "LSU"],
    [4, "SMU"],
    [17, "Tennessee"],
  ].map(([w, school]) => ({
    season: 2029,
    displayed_week: "Week " + w,
    kind: "user_vs_user",
    home: { team: "Baylor" },
    away: { team: school },
  })) as Snapshot["schedule"]["data"];
  const rows = scheduleAudit(room, games);
  const b = rows.find((x) => x.team === "Baylor")!;
  assert.equal(b.home, 3);
  assert.deepEqual(b.conflicts, [4]);
  assert.deepEqual(b.repeats, ["LSU"]);
  assert(!rows.some((r) => r.team === "Houston"));
});
test("reminders skip EA and website ready, vacation, silent, pending, extended, CPU and ambiguous mentions", () => {
  const r = structuredClone(initial);
  r.players[2].noResponse24h = true;
  r.players[3].onVacation = true;
  r.cpuTerms = [{ team: "SMU", season: 2029, from: 1 }];
  assert.deepEqual(
    waitingCoaches(r, [8]).map((p) => p.id),
    [1],
  );
  r.extensionRequests[0].status = "granted";
  assert.deepEqual(
    waitingCoaches(r, [8]).map((p) => p.id),
    [1],
  );
  assert.deepEqual(waitingCoaches(r, [8], [1]), []);
  assert.equal(
    observe(r, [8], {}, Date.now(), [1])[r.currentWeek].some(
      (p) => p.name === r.players[0].name,
    ),
    false,
  );
  const id = "123456789123456789";
  assert.throws(() => targetedMessage([id, id], "x", "x"));
  assert.throws(() => targetedMessage(["@everyone"], "x", "x"));
  const m = targetedMessage([id], "@everyone", "x");
  assert.deepEqual(m.allowed_mentions, { parse: [], users: [id] });
  assert(!statusCheck(r, null, 42).ready);
  assert.equal(modeTab("operations"), "operations");
});
test("observations exclude initial check-ins, retain misses, and measure explicit kickoff responses", () => {
  const r = structuredClone(initial),
    start = Date.parse("2029-10-10T12:00Z");
  r.advanceWindow = {
    date: "2029-10-10",
    startHour: 8,
    endHour: 8,
    exactAt: new Date(start + 60000).toISOString(),
  };
  const match = r.genesisPicks!.matchups[1];
  const proposal = suggest(
    match,
    { at: new Date(start + 10000000).toISOString(), zone: "America/New_York" },
    "100",
    start,
  );
  r.genesisPicks!.matchups[1] = vote(
    proposal,
    "confirm",
    "123",
    "away",
    "100",
    "101",
    start + 3 * 60000,
  );
  const a = observe(r, [], {}, start);
  const b = observe(r, [], a, start + 120000);
  const rows = accountability(observe(r, [1], b, start + 300000));
  assert.equal(rows.find((x) => x.team === "Baylor")!.checkIn, 5);
  assert.equal(rows.find((x) => x.team === "Baylor")!.missed, 1);
  assert.equal(rows.find((x) => x.team === "Houston")!.checkIn, null);
  assert.equal(rows.find((x) => x.team === "LSU")!.response, 3);
});
test("game day accepts canonical links after lock and drops expired, settled and fraudulent streams", () => {
  const room = structuredClone(initial),
    match = room.genesisPicks!.matchups[1],
    now = Date.parse("2029-10-10T12:00Z");
  assert.equal(streamLink("https://twitch.tv.bad.test/me"), null);
  const url = streamLink(
    "https://youtu.be/abcdefghijkl".slice(0, -1) + "?t=3",
  )!;
  assert.equal(url.url, "https://www.youtube.com/watch?v=abcdefghijk");
  const updated = advanceWatch(
    room,
    {
      ...match,
      status: "locked",
      lockedAt: new Date(now - 20000).toISOString(),
    },
    now,
    { ...url, at: now },
  );
  room.genesisPicks!.matchups[1] = updated.genesisPicks!.matchups[1];
  assert.equal(featuredStreams(room, now).length, 1);
  assert.equal(featuredStreams(room, now + 151 * 60000).length, 0);
  updated.genesisPicks!.matchups[1].status = "settled";
  assert.equal(featuredStreams(room, now).length, 0);
});
test("projected depth excludes active redshirts, restores them next year and accounts for commits", () => {
  const players = [
    { pos: "QB", year: "SR", overall: 89 },
    { pos: "QB", year: "FR", overall: 92, redshirt: true },
  ];
  const team = { players } as Parameters<typeof depth>[0];
  const row = depth(team, [team], [{ pos: "QB" }])[0];
  assert.equal(row.starters[0].year, "SR");
  assert.equal(row.returners[0].year, "FR");
  assert.equal(row.leaving, 1);
  assert.equal(row.incoming, 1);
  assert.equal(row.need, 0);
  const g = fit(
    { position: "WR", dealbreaker: "Playing Style", archetype: "Speedster" },
    [
      {
        name: "Playing Style · WR - Speedster",
        rank: 3,
        letter: "A-",
        previous: "A",
      },
    ],
  );
  assert.equal(g?.rank, 3);
  assert(concern(g));
  assert(!concern(null));
});
test("no private coach feed or commissioner action without a session", async () => {
  for (const method of [
    operations,
    operation,
    insights,
    targets,
    saveTargets,
  ]) {
    const res = await method(new Request("https://fixture.invalid/"));
    assert.equal(res.status, 403);
    assert.match(res.headers.get("Cache-Control") || "", /no-store/);
  }
});
