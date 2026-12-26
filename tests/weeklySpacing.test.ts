import test from "node:test";
import assert from "node:assert/strict";
import { magazine } from "../lib/magazine";
import { scoreLine } from "../lib/newsroom";
import { checkEdition } from "../lib/editionSeal";
test("Power 10 precedes all tiers, games have dividers across posts, and each award has breathing room", () => {
  const opening = Array.from({ length: 20 }, (_, i) => ({
    name: "School " + (i + 1),
    wins: 4,
    losses: 1,
    rank: i + 1,
    schedule: [],
    player: true,
  }));
  const games = [0, 2, 4].map((i) => ({
    week: 4,
    pvp: true,
    home: { ...opening[i], score: 21 + i },
    away: { ...opening[i + 1], score: 20 },
  }));
  type Args = Parameters<typeof magazine>;
  const news = {
    opening,
    week: 5,
    season: 2029,
    fresh: true,
    issues: { involvedGenesis: 0 },
    fixtures: [],
    games,
  } as unknown as Args[0];
  const card = {
    title: "Genesis SportsCenter • Week 4 recap",
    url: "https://genesiscfb.vercel.app/sportscenter?week=4",
    description: "Finals",
    footer: { text: "Week 4" },
    fields: news.games.map((g) => ({
      name: scoreLine(g) + " · PvP",
      value: "Game report. ".repeat(85).trim(),
    })),
  } as unknown as Args[4];
  const { posts, art } = magazine(
    news,
    {} as Args[1],
    null,
    null,
    card,
    (x) => x,
    {},
  );
  const i = posts.findIndex((p) => p.includes("Power Rankings"));
  assert.equal(art[i].title, "POWER 10");
  assert.doesNotMatch(posts[i], /Tier|School/);
  assert.match(posts[i + 1], /^## 👑 Tier 1/);
  const text = posts.join("\n");
  assert.equal(text.match(/━+\n\n### School/g)?.length, 2);
  assert.match(
    text,
    /representative\.\n\n\*\*Fewest points allowed.*\n\n\*\*Narrowest escape/,
  );
  assert.ok(posts.every((p) => p.length > 0 && p.length <= 2000));
  assert.ok(checkEdition(posts));
});
