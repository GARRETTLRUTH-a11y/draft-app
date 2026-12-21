import test from "node:test";
import assert from "node:assert/strict";
import type { News } from "../lib/newsroom";
import type { WeeklyAwards, Division } from "../lib/weeklyAwards";
import { sportsCenterCard, sportsCenterEdition } from "../lib/sportsCenterCard";

function fixture() {
  const games = [
    {
      home: { name: "Eagles", score: 45, poll: null },
      away: { name: "Bears", score: 0, poll: null },
      upset: false,
    },
    {
      home: { name: "Lions", score: 28, poll: 8 },
      away: { name: "Hawks", score: 57, poll: 2 },
      upset: false,
    },
    {
      home: { name: "Rams", score: 40, poll: 11 },
      away: { name: "Cougars", score: 41, poll: null },
      upset: true,
    },
    {
      home: { name: "Tigers", score: 38, poll: null },
      away: { name: "Owls", score: 7, poll: null },
      upset: false,
      pvp: false,
    },
    {
      home: { name: "Future", score: 89, poll: 3 },
      away: { name: "Future", score: 0, poll: 1 },
      upset: true,
      week: 3,
    },
  ].map((g) => ({ week: 2, pvp: true, ...g }));
  const news = {
    week: 3,
    syncedAt: "2026-12-21T13:30:00Z",
    season: 2029,
    version: 7,
    fresh: true,
    games,
  } as unknown as News;
  function division(
    name: string,
    school: string,
    opponent: string,
    score: string,
    games: number,
    yards: number,
  ): Division {
    return {
      games,
      covered: games,
      waiting: 0,
      review: 0,
      voided: 0,
      defense: [],
      offense: [
        {
          name,
          school,
          opponent,
          score,
          position: "WR",
          points: 50,
          line: yards + " rec yds",
          figures: {
            receiveReceptions: 8,
            receivingYards: yards,
            receiveTouchdowns: 4,
          },
        },
      ],
    };
  }
  const awards: WeeklyAwards = {
    syncedAt: news.syncedAt,
    week: 2,
    current: 3,
    season: 2029,
    version: 7,
    fresh: true,
    extras: [],
    pvp: division("A.Fox", "Eagles", "Bears", "W 45–0", 3, 249),
    cpu: division("B.Ray", "Tigers", "Owls", "W 38–7", 1, 201),
  };
  return { news, awards };
}
test("Discord and member stories share one completed slate and the same verified numbers", () => {
  const { news, awards } = fixture();
  const { card, stories } = sportsCenterEdition(news, awards)!;
  assert.deepEqual(card, sportsCenterCard(news, awards));
  assert.equal(stories.games.length, 3);
  assert.match(stories.headline!, /A. Fox caught four touchdowns.*Bears/);
  assert.match(stories.stat!, /8 of their 16 catches.*450 receiving yards/);
  assert.match(stories.disappointment!, /No. 8 Lions another 28.*57–56/);
  assert.match(stories.games[0].story, /Rams scored 40/);
  assert.match(stories.games[1].story, /only top-10/);
  assert.match(stories.games[2].story, /shut out/);
  assert.doesNotMatch(JSON.stringify(card), /Future/);
  for (const game of stories.games)
    assert.ok(
      card.fields.some(
        (f) => f.name.includes(game.score) && f.value === game.story,
      ),
    );
  for (const value of [stories.headline, stories.disappointment, stories.stat])
    assert.ok(card.fields.some((f) => f.value === value));
});
test("Missing, tied, stale or mismatched performances cannot drive a weekly headline or combined stat", () => {
  const { news, awards } = fixture();
  const p = awards.pvp,
    player = p.offense[0];
  for (const a of [
    null,
    { ...awards, fresh: false },
    { ...awards, week: 1 },
    { ...awards, version: 99 },
    ...[
      { review: 1 },
      { waiting: 1 },
      { covered: 1 },
      { offense: [player, player] },
      { offense: [{ ...player, score: "W 47–0" }] },
      { offense: [{ ...player, opponent: "Wolves" }] },
    ].map((x) => ({ ...awards, pvp: { ...p, ...x } })),
  ]) {
    const { stories } = sportsCenterEdition(news, a)!;
    assert.doesNotMatch(JSON.stringify(stories), /Fox|Ray|450 receiving/);
    assert.match(stories.headline!, /Rams.*Cougars/);
  }
  const { stories } = sportsCenterEdition(news, {
    ...awards,
    cpu: { ...awards.cpu, waiting: 1 },
  })!;
  assert.match(stories.stat!, /31.1 yards per catch/);
});
test("No PvP means no manufactured rivalry or disappointment, and no Discord mention escapes", () => {
  const { news, awards } = fixture();
  news.games = news.games.filter((g) => !g.pvp);
  awards.cpu.offense[0].name = "<@123> @everyone";
  const { card, stories } = sportsCenterEdition(news, {
    ...awards,
    pvp: { ...awards.pvp, games: 0 },
  })!;
  assert.deepEqual(stories, {
    games: [],
    headline: null,
    stat: null,
    disappointment: null,
  });
  assert.doesNotMatch(JSON.stringify(card), /[@<>]/);
});
