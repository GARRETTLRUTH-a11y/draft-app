import { test } from "node:test";
import assert from "node:assert/strict";
import { sportsCenterEdition } from "../lib/sportsCenterCard";
import { weeklyText } from "../lib/weeklyText";
import { weeklyEdition } from "../lib/weeklyEdition";
import { recruitingReport } from "../lib/weeklyRecruiting";
import type { News } from "../lib/newsroom";
import type { Center } from "../lib/recruiting";
import type { WeeklyAwards } from "../lib/weeklyAwards";
import { sendWeeklyText } from "../lib/discordSend";
const base = { fresh: true, season: 2029, version: 11 };
const games = Array.from({ length: 16 }, (_, i) => ({
  week: 4,
  pvp: i < 3,
  upset: false,
  away: { key: 2 * i, name: "Away" + i, score: 31, player: true, poll: null },
  home: {
    key: 2 * i + 1,
    name: "Home" + i,
    score: 28,
    player: i < 3,
    poll: null,
  },
}));
const news = {
  ...base,
  week: 5,
  games,
  issues: { involvedGenesis: 0 },
  mismatches: 0,
  rankings: [],
  fixtures: [
    { week: 5, away: 0, home: 2, awayName: "Away0", homeName: "Away1" },
  ],
} as unknown as News;
const allRows = Array.from({ length: 15 }, (_, i) => ({
  name: "School" + i,
  rank: i + 10,
  change: i === 14 ? 22 : i === 11 ? -6 : 1,
}));
const events = Array.from({ length: 190 }, (_, i) => ({
  period: "Week 4",
  prospect: i,
  destination: "School1",
  headline: "Player" + i + " commits to School1",
  stars: (i % 3) + 3,
  kind: i === 0 ? "Flip" : "Commitment",
  nationalRank: i + 1,
  position: "WR",
}));
const center = {
  ...base,
  week: "Week 5",
  tables: [{ week: 4, rows: allRows.slice(0, 10), allRows }],
  news: [
    ...events,
    events[0],
    ...[
      { transfer: true },
      { kind: "Signing" },
      { kind: "Decommitment" },
      { period: "Week 5" },
      { destination: undefined },
    ].map((x) => ({ ...events[0], prospect: 999, headline: "SKIP", ...x })),
  ],
} as unknown as Center;
test("full Discord and member recaps retain every game and commit once", () => {
  const division = { games: 0, offense: [], defense: [] };
  const awards = {
    ...base,
    current: 5,
    week: 4,
    gameStars: [
      { away: 30, home: 31, lines: ["A. Runner (Away15) · 165 rush yds"] },
    ],
    pvp: division,
    cpu: division,
    extras: [],
  } as unknown as WeeklyAwards;
  const { card, stories } = sportsCenterEdition(news, awards, center)!;
  assert.equal(stories.games.length, 16);
  assert.equal(stories.games[0].next.length, 2);
  assert.match(stories.games[0].next[0], /Away0 vs. Away1/);
  assert.match(stories.games.at(-1)!.story, /165 rush yds/);
  const report = weeklyEdition(news, center, null, true, true);
  const pages = weeklyText("Week 5", 2029, report, card);
  const full = pages.join("\n");
  assert.ok(pages.length > 6 && pages.every((x) => x.length <= 2000));
  assert.doesNotMatch(full, /SKIP|See the full edition/);
  for (const g of stories.games) assert.ok(full.includes(g.score));
  for (const e of events) assert.equal(full.split(e.headline).length, 2);
  assert.ok(
    full.indexOf("Top 10 Genesis") < full.indexOf("Big Movers") &&
      full.indexOf("Big Movers") < full.indexOf("Hard Commits"),
  );
  assert.match(full, /School14 · #46 → #24/);
  assert.match(full, /School11 · #15 → #21/);
  assert.equal(full.split("Top 10 Genesis").length, 2);
  assert.ok(full.indexOf("Player2 commits") < full.indexOf("Player0 commits"));
});
test("missing data never substitutes future rankings or stale commitments", () => {
  assert.equal(recruitingReport(news, center, 3).table, undefined);
  assert.equal(
    recruitingReport(news, { ...center, version: 10 }, 4).commits.length,
    0,
  );
  assert.ok(
    weeklyEdition(news, center, null, true, false).includes(
      "Player189 commits",
    ),
  );
});
test("an oversized line including emoji survives pagination", () => {
  const pages = weeklyText(
    "Week 5",
    2029,
    "**Stars**\n" + "🏈".repeat(4000),
    null,
  );
  assert.ok(
    pages.every((x) => x.length <= 2000 && !/[\uD800-\uDFFF]/u.test(x)),
  );
  assert.equal(pages.join("").split("🏈").length, 4001);
});
test("Discord rate limit retry preserves nonce and disables pings", async (t) => {
  const prev = process.env.DISCORD_BOT_TOKEN;
  process.env.DISCORD_BOT_TOKEN = "test";
  t.after(() => {
    if (prev === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = prev;
  });
  const bodies: string[] = [];
  t.mock.method(globalThis, "fetch", async (_: unknown, opts: RequestInit) => {
    bodies.push(String(opts.body));
    return bodies.length === 1
      ? Response.json({ retry_after: 0.01 }, { status: 429 })
      : Response.json({});
  });
  assert.ok((await sendWeeklyText("123456789012345678", "weekly", "same")).ok);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], bodies[1]);
  assert.deepEqual(JSON.parse(bodies[0]).allowed_mentions.parse, []);
});
