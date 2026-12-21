import { test } from "node:test";
import assert from "node:assert/strict";
import { readRules, rulesChannel } from "../lib/leagueRules";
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
