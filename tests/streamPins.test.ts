import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { generateKeyPairSync, sign } from "node:crypto";
import { getCache } from "@vercel/functions";
import { POST } from "../app/api/discord/interactions/route";
import { genesisRoom } from "../lib/genesisRelease";
import { botId, server } from "../lib/discordActivity";
import { PVP_PARENT_CHANNEL_ID } from "../lib/discordPvpThreads";
import { syncMedia, pinCandidates, streamHeader } from "../lib/pvpMedia";
import type { GenesisPickMatchup, SeasonData } from "../lib/season";
import { initial } from "../lib/botDesk";
import { pack } from "../lib/botStore";

const thread = "155500000000000001",
  id = "155500000000000002";
const url = "https://youtu.be/0123456789A?t=30";
const coach = "155500000000000003";
const path = "/api/v10/channels/" + thread + "/messages";
const game = {
  id: "match",
  threadId: thread,
  seasonYear: 2029,
  seasonWeek: 5,
  stage: "Week 4",
  createdAt: new Date(Date.now() - 60000).toISOString(),
  status: "open",
  awayTeam: "Duke",
  homeTeam: "Baylor",
  awayLine: 3,
  picks: {},
  displayLine: "Baylor -3",
  starterMessageId: "starter",
  pickSummaryMessageId: "summary",
};
const room = {
  id: genesisRoom,
  user_id: "host",
  updated_at: game.createdAt,
  season_data: {
    players: [{ name: "Example", id: 1, team: "Duke" }],
    seasonYear: 2029,
    currentWeek: 5,
    discordTeamRoleIds: { Duke: "away", Baylor: "home" },
    genesisPicks: {
      matchups: [game],
      leaderboardChannelId: "board",
      leaderboardMessageId: "first",
      bankrollLeaderboardMessageId: "second",
    },
  },
};
const message = {
  id,
  channel_id: thread,
  type: 0,
  author: { id: botId, bot: true },
  timestamp: new Date().toISOString(),
  content:
    "📺 <@" +
    coach +
    "> posted the game stream: " +
    url +
    "\n" +
    streamHeader +
    "\n**0** picks locked in. No additional picks will be accepted.",
};
const locked = {
  ...game,
  status: "locked",
  watch: { since: Date.now() - 9000, stream: { at: Date.now() - 8000, url } },
} as unknown as GenesisPickMatchup;

test("Only the matching Genesis stream announcement qualifies for catch-up", async () => {
  const select = (m: typeof message) =>
    pinCandidates([m], locked, botId, async () => false);
  assert.deepEqual(await select(message), [message]);
  for (const change of [
    { author: { id: coach, bot: true } },
    { author: { id: coach, bot: false } },
    { channel_id: coach },
    { webhook_id: coach },
    { pinned: true },
    { content: url },
    { content: message.content.replace(url, url + "0") },
    { content: message.content.replace(streamHeader, "Other post") },
  ])
    assert.deepEqual(await select({ ...message, ...change }), []);
});

test("Signed slash and modal submissions pin the exact public message after saving and report failures privately", async (t) => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const env = process.env;
  process.env = {
    ...env,
    DISCORD_APPLICATION_ID: botId,
    DISCORD_BOT_TOKEN: "test",
    DISCORD_PUBLIC_KEY: publicKey
      .export({ format: "der", type: "spki" })
      .subarray(-32)
      .toString("hex"),
    NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "test",
  };
  t.after(() => {
    process.env = env;
  });
  const queue: (() => Promise<void>)[] = [];
  t.mock.method(
    createRequire(import.meta.url)("next/server"),
    "after",
    (fn: () => Promise<void>) => queue.push(fn),
  );
  let calls: string[] = [],
    receipt = "",
    pin = 204,
    post = 200,
    media = true,
    content = "";
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init),
        u = new URL(req.url);
      if (u.hostname === "database.invalid") {
        if (u.pathname.includes("/bucket/"))
          return Response.json({ public: false });
        if (u.pathname.includes("/object/list/"))
          return Response.json(media ? [] : [{ name: "000000000001.json" }]);
        if (u.pathname.startsWith("/storage/"))
          return Response.json(
            pack("settings", 1, {
              options: { ...initial, media },
              newsSince: 0,
            }),
          );
        if (u.pathname.endsWith("/discord_links")) return Response.json([]);
        if (req.method === "PATCH") {
          calls.push("save");
          const m = (await req.json()).season_data.genesisPicks.matchups[0];
          assert.equal(m.status, "locked");
          assert.equal(m.watch.stream.url, url);
          return Response.json([
            { id: genesisRoom, updated_at: room.updated_at },
          ]);
        }
        return Response.json([room]);
      }
      assert.equal(u.hostname, "discord.com");
      if (u.pathname.endsWith("/messages/@original")) {
        receipt = (await req.json()).content;
        return Response.json({});
      }
      if (u.pathname === path && req.method === "POST") {
        calls.push("post");
        content = (await req.json()).content;
        return Response.json({ id, channel_id: thread }, { status: post });
      }
      if (req.method === "PUT") {
        calls.push(u.pathname);
        return new Response(null, { status: pin });
      }
      return Response.json({ id: "board" });
    },
  );
  async function submit(modal = false, role = "away") {
    calls = [];
    receipt = "";
    content = "";
    const data = modal
      ? {
          custom_id: "genesis_stream_modal:" + genesisRoom + ":match",
          components: [
            { components: [{ custom_id: "stream_url", value: url }] },
          ],
        }
      : { name: "stream", options: [{ name: "link", value: url }] };
    const body = JSON.stringify({
      type: modal ? 5 : 2,
      application_id: botId,
      token: "test",
      guild_id: server,
      channel_id: thread,
      member: { user: { id: coach }, roles: [role] },
      data,
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const signature = sign(null, Buffer.from(ts + body), privateKey).toString(
      "hex",
    );
    const ack = await POST(
      new Request("https://example.invalid/api/discord/interactions", {
        method: "POST",
        headers: {
          "x-signature-ed25519": signature,
          "x-signature-timestamp": ts,
        },
        body,
      }),
    );
    assert.deepEqual(await ack.json(), { type: 5, data: { flags: 64 } });
    assert.deepEqual(calls, []);
    assert.equal(queue.length, 1);
    await queue.shift()!();
    return receipt;
  }
  for (const modal of [false, true]) {
    assert.match(await submit(modal), /posted and pinned/);
    assert.equal(content, message.content);
    assert.deepEqual(calls, ["save", "post", path + "/pins/" + id]);
  }
  assert.match(await submit(false, "other"), /Only one/);
  assert.deepEqual(calls, []);
  pin = 403;
  assert.match(await submit(), /Pin Messages/);
  assert.deepEqual(calls, ["save", "post", path + "/pins/" + id]);
  post = 403;
  assert.match(await submit(), /couldn’t confirm the Discord post/);
  assert.deepEqual(calls, ["save", "post"]);
  post = 200;
  media = false;
  assert.match(await submit(), /syncing is off/);
  assert.deepEqual(calls, ["save", "post"]);
});

test("A pre-fix cursor can recover a missed pin, retry on failure and resume incremental scanning", async (t) => {
  const env = process.env;
  process.env = {
    ...env,
    DISCORD_APPLICATION_ID: botId,
    DISCORD_BOT_TOKEN: "test",
  };
  t.after(() => {
    process.env = env;
  });
  const key = "genesis-media-v2/" + thread;
  const cache = getCache();
  const last = "155500000000000099";
  await cache.set(key, last, { ttl: 30 });
  const pins: string[] = [],
    scans: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init),
        u = new URL(req.url);
      if (u.pathname.endsWith(PVP_PARENT_CHANNEL_ID))
        return Response.json({ id: PVP_PARENT_CHANNEL_ID, guild_id: server });
      if (u.pathname.endsWith(thread))
        return Response.json({
          id: thread,
          parent_id: PVP_PARENT_CHANNEL_ID,
          guild_id: server,
          type: 11,
        });
      if (req.method === "PUT") {
        pins.push(u.pathname);
        return new Response(null, { status: pins.length === 1 ? 503 : 204 });
      }
      scans.push(u.search);
      return Response.json(
        u.searchParams.has("after")
          ? []
          : [message, { ...message, id: last, content: "Highlights " + url }],
      );
    },
  );
  const data = {
    ...room.season_data,
    genesisPicks: { matchups: [locked] },
  } as unknown as SeasonData;
  for (let i = 0; i < 3; i++)
    await syncMedia({} as Parameters<typeof syncMedia>[0], data);
  assert.deepEqual(pins, [path + "/pins/" + id, path + "/pins/" + id]);
  assert.deepEqual(scans, [
    "?limit=100",
    "?limit=100",
    "?limit=100&after=" + last,
  ]);
});
