import { test } from "node:test";
import assert from "node:assert/strict";
import { readRules, rulesChannel, archiveRules } from "../lib/leagueRules";
import { GET } from "../app/api/genesis/rules/route";
const guild = "123456789012345678";
const channel = {
  id: "123456789012345679",
  type: 0,
  name: "📕︱rules",
  guild_id: guild,
};
test("Rules are member-only and do not guess between similar channels", async () => {
  assert.equal((await GET(new Request("https://example.org"))).status, 401);
  for (const channels of [
    [channel, channel],
    [{ ...channel, name: "rules-discussion" }],
    [{ ...channel, guild_id: "other" }],
  ])
    assert.throws(() => rulesChannel(channels, guild));
});
test("Read-only rules sync preserves order and attachments without sharing author details", async () => {
  const post = {
    id: guild,
    channel_id: channel.id,
    type: 0,
    author: { username: "private" },
    content: "First",
    timestamp: "2026-01-01",
  };
  const replies = [
    { guild_id: guild },
    [channel],
    [
      {
        ...post,
        id: channel.id,
        content: "Second",
        attachments: [
          {
            url: "https://cdn.discordapp.com/attachments/123/456/rules.png",
            filename: "rules.png",
            content_type: "image/png",
          },
        ],
      },
      post,
    ],
  ];
  const feed = await readRules(
    {
      NODE_ENV: "test",
      DISCORD_BOT_TOKEN: "test",
      DISCORD_CHANNEL_ID: guild,
    },
    async (url, init) => {
      assert.equal(init?.method ?? "GET", "GET");
      if (replies.length === 1)
        assert.ok(String(url).endsWith(channel.id + "/messages?limit=100"));
      return Response.json(replies.shift());
    },
  );
  assert.deepEqual(
    feed.posts.map((p) => p.text),
    ["First", "Second"],
  );
  assert.equal(feed.posts[1].files[0].image, true);
  assert.doesNotMatch(JSON.stringify(feed), /private/);
});
test("Saved rules retain searchable text and link to the message without expiring CDN credentials", async () => {
  const responses = [
    { guild_id: guild },
    [{ ...channel, name: "📚︱Ｒｕｌｅｓ" }],
    [
      {
        type: 0,
        channel_id: channel.id,
        id: guild,
        content: "Away team streams.",
        timestamp: "2026-12-20",
        attachments: [
          {
            filename: "a.png",
            url: "https://cdn.discordapp.com/attachments/123/456/a.png?ex=private",
            content_type: "image/png",
          },
        ],
      },
    ],
  ];
  let tries = 0;
  const live = await readRules(
    { NODE_ENV: "test", DISCORD_CHANNEL_ID: guild, DISCORD_BOT_TOKEN: "test" },
    async () => {
      if (!tries++)
        return new Response(null, {
          status: 429,
          headers: { "retry-after": "0" },
        });
      return Response.json(responses.shift());
    },
  );
  const saved = archiveRules(live, {
    "/attachments/123/456/a.png": "Gameplay rules",
  });
  assert.equal(tries, 4);
  assert.equal(saved.book.posts[0].files[0].transcript, "Gameplay rules");
  assert.equal(saved.book.posts[0].files[0].url, live.posts[0].url);
  assert.doesNotMatch(JSON.stringify(saved), /private/);
  assert.match(live.posts[0].files[0].url, /private/);
});
test("A renamed Discord rules channel is resolved by its official designation in the same guild", async () => {
  const data = [
    { guild_id: guild },
    [{ ...channel, name: "new-name", guild_id: undefined }],
    { id: guild, rules_channel_id: channel.id },
    [
      {
        type: 0,
        id: guild,
        channel_id: channel.id,
        content: "League rules",
        timestamp: "2026-12-20",
      },
    ],
  ];
  const result = await readRules(
    { NODE_ENV: "test", DISCORD_CHANNEL_ID: guild, DISCORD_BOT_TOKEN: "test" },
    async () => Response.json(data.shift()),
  );
  assert.ok(result.url.endsWith(channel.id));
  assert.equal(
    rulesChannel([{ ...channel, name: "📕︱ʀᴜʟᴇꜱ" }], guild).id,
    channel.id,
  );
});

import { historicalRules } from "../lib/leagueRules";
import { chapters } from "../lib/rulebook";
test("Poster fallback stays labeled as historical and has no fake Discord links", () => {
  assert.equal(historicalRules("bad"), undefined);
  assert.equal(historicalRules("{}"), undefined);
  const old = historicalRules(
    JSON.stringify({
      title: "Earlier season",
      date: "2025-10-07",
      text: "## Gameplay\nTest policy.",
    }),
  )!;
  assert.equal(old.historical, "Earlier season");
  assert.equal(old.url, "");
  assert.equal(chapters(old)[0].rules[0].body, "Test policy.");
});
