import { test } from "node:test";
import assert from "node:assert/strict";
import { editionPosts, type EditionPost } from "../lib/editionMatch";
import { weeklyText } from "../lib/weeklyText";
import { gameFlow } from "../lib/gameFlow";
import { weeklyTiers } from "../lib/weeklyTiers";
import type { News } from "../lib/newsroom";
const card = {
  title: "Genesis SportsCenter • Week 4 recap",
  url: "https://genesiscfb.vercel.app/sportscenter?week=4",
  color: 0,
  description: "Recap",
  fields: [{ name: "Game", value: "A".repeat(2200) }],
  footer: { text: "Final" },
};
const messages = weeklyText(
  "Week 5",
  2029,
  "[Genesis SportsCenter](<https://genesiscfb.vercel.app/sportscenter>)",
  card,
)
  .map((content, i) => ({
    id: "12345678901234567" + i,
    content,
    type: 0,
    author: { id: "bot", bot: true },
    channel_id: "weekly",
  }))
  .reverse();
const pick = (posts: EditionPost[]) =>
  editionPosts(posts, "bot", "weekly", 2029, 5);
test("replacement targets a complete single edition from only the expected bot and channel", () => {
  assert.ok(messages.length >= 3);
  assert.equal(
    pick([
      ...messages,
      { ...messages[0], content: "Hello" },
      { ...messages[1], author: { id: "member" } },
      { ...messages[0], channel_id: "other" },
    ]).length,
    messages.length,
  );
  for (const change of [
    { reactions: [{}] },
    { webhook_id: "hook" },
    { attachments: [{}] },
    { pinned: true },
    { edited_timestamp: "today" },
    { thread: {} },
    { type: 19 },
  ])
    assert.deepEqual(
      pick([{ ...messages[0], ...change }, ...messages.slice(1)]),
      [],
    );
  assert.deepEqual(pick(messages.slice(1)), []);
  assert.deepEqual(pick([...messages, ...messages]), []);
});
test("team numbers reconcile to final scores before reporting comebacks and OT", () => {
  const a = { name: "Road", score: 24 },
    h = { name: "Home", score: 21 };
  const box = {
    Away: {
      Score: 24,
      Quarters: [7, 0, 3, 14],
      Stats: { offYardsGained: 333, turnovers: 1 },
    },
    Home: {
      Score: 21,
      Quarters: [7, 7, 7, 0],
      Stats: { offYardsGained: 386, turnovers: 3 },
    },
  };
  const story = gameFlow(box, a, h).join(" ");
  assert.match(story, /Down 10–21/);
  assert.match(story, /Home outgained Road 386–333/);
  assert.match(story, /1 turnover/);
  box.Away.Quarters = [3, 7, 7, 4, 3];
  box.Home.Quarters.push(0);
  assert.match(gameFlow(box, a, h)[0], /overtime/);
  box.Home.Quarters[0] = 14;
  assert.doesNotMatch(
    gameFlow(box, a, h).join(" "),
    /overtime|fourth|halftime/,
  );
});
test("all schools get tiers including idle teams and tied movers", () => {
  const news = {
    week: 5,
    fixtures: [],
    fresh: true,
    issues: { involvedGenesis: 0 },
    opening: Array.from({ length: 20 }, (_, i) => ({
      name: "School " + i,
      rank: i + 1,
      last: i < 2 ? i + 3 : i - 1,
      wins: 0,
      losses: 0,
      schedule: [],
    })),
  } as unknown as News;
  const rows = weeklyTiers(news);
  assert.equal(rows.filter((r) => r.name.includes("Tier ")).length, 4);
  assert.equal(rows.filter((r) => r.body.includes("Open date")).length, 20);
  assert.match(
    rows.find((r) => r.name.includes("Risers"))!.body,
    /School 0.*\nSchool 1/,
  );
});
