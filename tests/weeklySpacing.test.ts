import test from "node:test";
import assert from "node:assert/strict";
import { magazine } from "../lib/magazine";
import { scoreLine } from "../lib/newsroom";
import { checkEdition } from "../lib/editionSeal";
test("Power 10 stays associated with rankings on the website, games have dividers across posts, and each award has breathing room", () => {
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
  assert.match(posts[i], /## 👑 Tier 1/);
  const text = posts.join("\n");
  assert.equal(text.match(/─+  \*\*PvP \d\*\*  ─+\n\n### School/g)?.length, 3);
  assert.match(
    text,
    /representative\.\n\n\*\*Fewest points allowed.*\n\n\*\*Narrowest escape/,
  );
  assert.ok(posts.every((p) => p.length > 0 && p.length <= 2000));
  assert.ok(checkEdition(posts));
});

import { reformatRecaps } from "../lib/recapLayout";
import { sealEdition, editionFooter, endLine } from "../lib/editionSeal";
import { stripIndex } from "../lib/weekIndex";
test("Retrofit preserves message boundaries and resets numbering for CPU games", () => {
  const original = sealEdition([
    "# Week 5 preview · 2029\n\n**Jump to**",
    endLine + "\n## 🤝 PvP Recaps\n\n### Game A\nFinal",
    endLine + "\n\n### Game B",
    endLine + "\n## 🎮 CPU Recaps\n\n### Game C\n\n### Game D",
    "## 🏆 Players of the Week\n### No separator",
    editionFooter("https://genesiscfb.vercel.app/sportscenter?week=4"),
  ]);
  original[0] += "\nlinks";
  const next = reformatRecaps(original);
  assert.equal(original.length, next.length);
  assert.equal(next[0], original[0]);
  assert.match(next[1], /PvP 1/);
  assert.match(next[2], /^─+  \*\*PvP 2/);
  assert.match(next[3], /CPU 1[\s\S]*CPU 2/);
  assert.equal(original[4], next[4]);
  assert.ok(checkEdition(next.map(stripIndex)));
});
