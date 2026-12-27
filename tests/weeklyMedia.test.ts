import { test } from "node:test";
import assert from "node:assert/strict";
import { publishedWeek } from "../lib/weeklyMirror";
import { pinCandidates, pinMedia, threadMedia } from "../lib/pvpMedia";
import { linkedCover, imageName } from "../lib/weekIndex";
import { sealEdition, editionFooter } from "../lib/editionSeal";
import type { GenesisPickMatchup as Game } from "../lib/season";
const app = "134500000000000001",
  channel = "234500000000000001",
  guild = "334500000000000001",
  coach = "434500000000000001";
test("Only the complete current edition is mirrored. Reactions, art, role colors and links survive", () => {
  const parts = sealEdition([
    "# Week 5 preview · 2029\n\n**Jump to**",
    "## Power Rankings\n<@&" + coach + ">",
    "# Genesis SportsCenter • Week 4 recap\nA",
    "## League Links\n[Genesis SportsCenter]\n" +
      editionFooter("https://genesiscfb.vercel.app/sportscenter?week=4"),
  ]);
  const ids = parts.map((_, i) => coach + i);
  const data = parts
    .map((s, i) => ({
      author: { id: app, bot: true },
      id: ids[i],
      channel_id: channel,
      content: i ? s : linkedCover(parts, ids, guild, channel),
      type: 0,
      reactions: [{}],
      attachments: [
        {
          filename: imageName(i),
          url: "https://cdn.discordapp.com/attachments/" + channel + "/" + i,
        },
      ],
    }))
    .reverse();
  const read = (week = 5) =>
    publishedWeek(
      data,
      [
        {
          id: coach,
          name: "Baylor",
          permissions: "0",
          position: 1,
          managed: false,
          color: 255,
        },
      ],
      guild,
      channel,
      app,
      2029,
      week,
    );
  assert.equal(read()?.parts.filter((p) => p.image).length, 4);
  assert.equal(read()?.schools[coach].color, "#0000ff");
  assert.equal(read()?.parts[0].text.includes("Jump to"), false);
  assert.equal(read(6), null);
  data[2].content += "changed";
  assert.equal(read(), null);
});
const game = {
  threadId: channel,
  status: "settled",
  createdAt: "2025-01-01",
  settledAt: "2025-01-03",
} as Game;
const msg = {
  type: 0,
  author: { id: coach },
  timestamp: "2025-01-02",
  channel_id: channel,
  id: coach + "0",
  content: "https://www.twitch.tv/school",
};
const end = {
  ...msg,
  id: coach + "1",
  timestamp: "2025-01-04",
  content: "https://youtu.be/abcdefghijk",
};
const yes = async (id: string) => id === coach;
test("Original broadcast and separate postgame video are both pinned even after settlement", async () => {
  assert.deepEqual(await pinCandidates([end, msg], game, app, yes), [msg, end]);
  assert.deepEqual(
    await pinCandidates(
      [
        { ...end, pinned: true },
        { ...msg, pinned: true },
      ],
      game,
      app,
      yes,
    ),
    [],
  );
});
test("No unrelated thread, unauthorized author, webhook, bot chatter, text-only, or fake host", async () => {
  assert.deepEqual(
    await pinCandidates(
      [
        { ...msg, channel_id: guild },
        { ...end, author: { id: guild } },
        { ...msg, webhook_id: app },
        { ...end, author: { id: app, bot: true } },
        { ...msg, content: "highlights!" },
        { ...msg, content: "https://www.twitch.tv.example.com/user" },
      ],
      game,
      app,
      yes,
    ),
    [],
  );
});
test("Detect uploaded reels, Shorts and the Genesis bot's own labeled video", async () => {
  for (const v of [
    {
      ...end,
      content: "",
      attachments: [{ filename: "game.mp4", content_type: "video/mp4" }],
    },
    { ...end, content: "Highlights https://youtube.com/shorts/abcdefghijk" },
    {
      ...end,
      content: "Highlights " + end.content,
      author: { id: app, bot: true },
    },
  ])
    assert.deepEqual(await pinCandidates([v], game, app, yes), [v]);
});
test("PUT only the original thread message and surface rejected pins for retry", async (t) => {
  const prev = process.env.DISCORD_BOT_TOKEN;
  process.env.DISCORD_BOT_TOKEN = "mock";
  t.after(() => {
    if (prev) process.env.DISCORD_BOT_TOKEN = prev;
    else delete process.env.DISCORD_BOT_TOKEN;
  });
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(
      url,
      "https://discord.com/api/v10/channels/" +
        channel +
        "/messages/pins/" +
        msg.id,
    );
    assert.equal(init.method, "PUT");
    return new Response(null, { status: 403 });
  });
  await assert.rejects(pinMedia(channel, msg.id), /403/);
});

test("only an authorized highlight triggers the camera, including previously pinned highlights", async () => {
  const pinned = { ...end, pinned: true };
  const out = await threadMedia([msg, pinned], game, app, yes);
  assert.equal(out.highlight, pinned);
  assert.deepEqual(out.pins, [msg]);
  for (const m of [
    msg,
    { ...msg, content: "Highlights coming later!" },
    { ...end, author: { id: guild } },
    { ...end, channel_id: guild },
  ])
    assert.equal((await threadMedia([m], game, app, yes)).highlight, undefined);
  assert.equal(
    (await threadMedia([{ ...msg, content: end.content }], game, app, yes))
      .highlight,
    undefined,
  );
});
