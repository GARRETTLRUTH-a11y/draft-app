import { test } from "node:test";
import assert from "node:assert/strict";
import {
  account,
  addTimer,
  announcements,
  emptyLedger,
  grade,
  offer,
  place,
  prices,
  profit,
  status,
  type Book,
  type Event,
} from "../lib/sportsbook";
import { GET } from "../app/api/genesis/sportsbook/route";
import { proxy } from "../proxy";
import { NextRequest } from "next/server";
const now = Date.parse("2026-12-20T20:00Z");
const away = {
  name: "Baylor",
  wins: 1,
  losses: 1,
  overall: 85,
  offense: 84,
  defense: 86,
  rank: null,
  record: "1-1",
};
const home = { ...away, name: "LSU" };
// A previously confirmed spread must survive changes to model pricing.
const line = prices(away, home, false, 2.5);
const game: Event = {
  id: "g",
  week: 3,
  away,
  home,
  status: "scheduled",
  line,
  score: null,
  neutral: false,
  kickoff: now + 60000,
};
const book: Book = {
  season: 2029,
  week: 3,
  syncedAt: new Date(now).toISOString(),
  checkedAt: now,
  fresh: true,
  version: 1,
  schools: ["Baylor", "LSU"],
  events: [game],
};
const pick = offer(line, "spread", "away");
const ledger = place(book, emptyLedger(), "g", "Baylor", pick, 300, now);
test("Symmetric ratings, neutral fields, no raw W-L bonus and moneyline payouts", () => {
  assert.equal(line.spread, 2.5);
  assert.equal(prices(away, home).spread, 1);
  assert.equal(prices(away, home, true).spread, 0);
  assert.equal(prices({ ...away, wins: 4 }, home).spread, 1);
  assert.ok(prices(away, { ...home, overall: 88 }).spread > 1);
  assert.equal(line.awayML, -line.homeML);
  assert.equal(profit(100, 150), 150);
  assert.equal(profit(100, -150), 66.67);
});
test("All six offers grade on the right side, including spread and total pushes", () => {
  const score = { away: 24, home: 26 };
  assert.equal(grade(pick, score), "won");
  assert.equal(grade(offer(line, "spread", "home"), score), "lost");
  assert.equal(grade(offer(line, "moneyline", "away"), score), "lost");
  assert.equal(grade(offer(line, "moneyline", "home"), score), "won");
  assert.equal(grade(offer(line, "total", "away"), score), "lost");
  assert.equal(grade(offer(line, "total", "home"), score), "won");
  assert.equal(grade({ ...pick, points: 2 }, score), "push");
  assert.equal(
    grade({ ...offer(line, "total", "home"), points: 50 }, score),
    "push",
  );
  assert.equal(grade(pick, { away: 0, home: 0 }), "pending");
});
test("Tickets reserve credits, reject duplicates, price changes and excess bets", () => {
  assert.equal(account(book, ledger, "Baylor").available, 200);
  assert.equal(account(book, ledger, "LSU").available, 500);
  assert.throws(
    () =>
      place(book, ledger, "g", "Baylor", offer(line, "spread", "home"), 5, now),
    /already/,
  );
  for (const n of [201, -1, 0, 1.5, Infinity])
    assert.throws(
      () =>
        place(
          book,
          ledger,
          "g",
          "Baylor",
          offer(line, "total", "home"),
          n,
          now,
        ),
      /whole/,
    );
  assert.throws(
    () => place(book, ledger, "g", "LSU", { ...pick, points: 3 }, 5, now),
    /changed/,
  );
});
test("Stored price survives rollover and corrected scores without double settlement", () => {
  const final: Event = {
    ...game,
    status: "final",
    line: null,
    score: { away: 24, home: 26 },
  };
  const read = (event: Event) =>
    account({ ...book, week: 4, events: [event] }, ledger, "Baylor").available;
  assert.equal(read(final), 800);
  assert.equal(read(final), 800);
  assert.equal(read({ ...final, score: { away: 21, home: 28 } }), 200);
  assert.equal(read({ ...final, status: "void" }), 500);
  assert.equal(read({ ...final, status: "review" }), 200);
  assert.equal(read({ ...final, kickoff: now - 1000 }), 500);
});
test("Stale feeds and kickoff boundaries lock picks, preview timers cannot override real locks", () => {
  const missing = { ...game, kickoff: null };
  const b = { ...book, events: [missing] };
  assert.equal(status(b, missing, ledger, now), "needs time");
  const local = addTimer(b, emptyLedger(), "g", now + 90000, now);
  assert.equal(status(b, missing, local, now), "open");
  assert.equal(status(book, game, local, now + 60000), "locked");
  assert.throws(() => addTimer(book, local, "g", now + 999999, now));
  assert.throws(() => place(book, local, "g", "Baylor", pick, 1, now + 60000));
  assert.throws(() =>
    place({ ...book, fresh: false }, local, "g", "Baylor", pick, 1, now),
  );
  assert.throws(() =>
    place({ ...book, week: 4 }, local, "g", "Baylor", pick, 1, now),
  );
});
test("Announcements contain prices, suppress locked games and separate prior finals", () => {
  assert.match(announcements(book).messages[0], /Moneyline/);
  assert.deepEqual(
    announcements({ ...book, checkedAt: now + 60000 }).messages,
    [],
  );
  assert.deepEqual(announcements({ ...book, fresh: false }).messages, []);
  assert.match(
    announcements({
      ...book,
      week: 4,
      events: [{ ...game, status: "final", score: { away: 21, home: 28 } }],
    }).messages[0],
    /Final/,
  );
});
test("Sportsbook is read-only, preview scoped and requires sign-in", async () => {
  const saved = { ...process.env };
  try {
    const url = "https://example.test/api/genesis/sportsbook";
    process.env.VERCEL_ENV = "production";
    assert.equal((await GET(new Request(url))).status, 404);
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_GIT_COMMIT_REF = "preview/genesis-dynasty-sync";
    assert.equal((await GET(new Request(url))).status, 401);
    assert.equal(proxy(new NextRequest(url, { method: "POST" })).status, 403);
  } finally {
    process.env = saved;
  }
});
test("Temporary pick pauses reject new tickets without blocking automatic grading", () => {
  const paused = { ...book, picksPause: now + 30000 };
  assert.throws(
    () => place(paused, emptyLedger(), "g", "Baylor", pick, 1, now),
    /unavailable/,
  );
  assert.equal(status(paused, game, ledger, now + 30001), "open");
  const final: Event = {
    ...game,
    status: "final",
    score: { away: 24, home: 26 },
  };
  assert.equal(
    account({ ...paused, events: [final] }, ledger, "Baylor").available,
    800,
  );
});
