import assert from "node:assert/strict";
import { test } from "node:test";
import {
  marker,
  markedTitle,
  setPlan,
  titleBoard,
  titleGames,
} from "../lib/pvpTitles";
import { safeTitle, syncTitles } from "../lib/pvpTitleSync";
import { PVP_PARENT_CHANNEL_ID } from "../lib/discordPvpThreads";
import { genesisRoom } from "../lib/genesisRelease";
import type { GenesisPickMatchup as Game, SeasonData } from "../lib/season";
const g = {
  id: "a",
  homeTeam: "Baylor",
  awayTeam: "Colorado",
  threadId: "124567890123456789",
  threadName: "Colorado at Baylor",
  status: "open",
  seasonYear: 2029,
  seasonWeek: 5,
  picks: [],
} as unknown as Game;
const room = (...matchups: Game[]) =>
  ({
    seasonYear: 2029,
    currentWeek: 5,
    genesisPicks: { matchups },
  }) as SeasonData;
const final: Game = {
  ...g,
  status: "settled",
  finalAwayScore: 0,
  finalHomeScore: 14,
};
const guild = "234567890123456781",
  bot = "334567890123456782";
const channel = {
  id: g.threadId,
  guild_id: guild,
  parent_id: PVP_PARENT_CHANNEL_ID,
  owner_id: bot,
  type: 11,
  name: "⭐ Colorado at Baylor",
  thread_metadata: { archived: false, locked: false },
};
test("plans change only the Discord title and valid final scores replace a planned sim", () => {
  const start = room(g);
  const next = setPlan(start, "a", "sim")!;
  assert.deepEqual(next, room({ ...g, threadPlan: "sim" }));
  assert.equal(g.threadPlan, undefined);
  const sim = markedTitle(next.genesisPicks!.matchups[0], channel.name);
  assert.equal(sim, "✳️ ⭐ Colorado at Baylor");
  const force = markedTitle({ ...g, threadPlan: "force" }, sim);
  assert.equal(force, "⛔️ ⭐ Colorado at Baylor");
  assert.equal(
    markedTitle({ ...g, threadPlan: "normal" }, force),
    channel.name,
  );
  const first = markedTitle({ ...final, threadPlan: "sim" }, sim);
  assert.equal(first, "✅ ⭐ Colorado at Baylor");
  assert.equal(markedTitle(final, first), first);
  assert.equal(titleBoard(room(final), "v1").games[0].score, "0–14");
  assert.equal(setPlan(room(final), "a", "force"), null);
  assert.equal(setPlan(room(g), "a", "settled"), null);
  assert.equal(marker({ ...final, finalHomeScore: 0 }), "normal");
  assert.equal(marker({ ...final, finalAwayScore: undefined }), "normal");
  assert.equal(marker({ ...final, status: "locked" }), "normal");
  assert.equal(
    marker({ ...g, status: "voided", voidReason: "force_win" }),
    "force",
  );
  assert.equal(
    marker({ ...g, status: "voided", voidReason: "auto_sim" }),
    "sim",
  );
  assert.ok(markedTitle(final, "x".repeat(97) + "🏈xx").length <= 100);
});
test("do not rename old, duplicate, CPU, archived, locked, unrelated or non-bot threads", () => {
  for (const mock of [
    { seasonWeek: 4 },
    { seasonYear: 2028 },
    { cpuOnly: true },
    { threadId: "" },
  ])
    assert.deepEqual(titleGames(room({ ...g, ...mock })), []);
  assert.deepEqual(titleGames(room(g, { ...g, id: "b" })), []);
  assert.deepEqual(
    titleGames({
      ...room(g),
      cpuTerms: [{ season: 2029, team: "Baylor", from: 4 }],
    }),
    [],
  );
  assert.equal(safeTitle(final, channel, guild, bot), "✅ " + channel.name);
  for (const mock of [
    { id: "wrong" },
    { owner_id: "wrong" },
    { parent_id: "elsewhere" },
    { guild_id: "wrong" },
    { type: 0 },
    { name: "Colorado at LSU" },
    { thread_metadata: { locked: true, archived: false } },
    { thread_metadata: { archived: true } },
  ])
    assert.equal(safeTitle(final, { ...channel, ...mock }, guild, bot), null);
});
test("catch up current finals by editing in place and verifying, no duplicate edits or messages", async (t) => {
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    GENESIS_RELEASE_MODE: "members",
    GENESIS_ROOM_ID: genesisRoom,
    GENESIS_LEAGUE_ID: "1",
    GENESIS_WEEK_PUBLISH: "enabled",
    DYNASTY_API_KEY: "mock",
    SUPABASE_SERVICE_ROLE_KEY: "mock",
    NEXT_PUBLIC_SUPABASE_URL: "https://mock.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "mock",
    DISCORD_CHANNEL_ID: PVP_PARENT_CHANNEL_ID,
    DISCORD_BOT_TOKEN: "mock",
    DISCORD_PUBLIC_KEY: "test",
    DISCORD_APPLICATION_ID: bot,
    CRON_SECRET: "test",
  });
  let name = channel.name;
  const writes: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, opts: RequestInit) => {
    if (url.endsWith("/channels/" + PVP_PARENT_CHANNEL_ID))
      return Response.json({ id: PVP_PARENT_CHANNEL_ID, guild_id: guild });
    assert.ok(url.endsWith("/channels/" + g.threadId));
    if (opts.method) {
      writes.push(opts.method);
      name = JSON.parse(String(opts.body)).name;
    }
    return Response.json({ ...channel, name });
  });
  const data = room(final, {
    ...final,
    seasonWeek: 3,
    id: "old",
    threadId: "534567890123456785",
  });
  const result = await syncTitles(data);
  assert.equal(result.finals, 1);
  assert.equal(result.updated, 1);
  assert.equal(name, "✅ " + channel.name);
  assert.equal((await syncTitles(data, "a")).verified, 1);
  assert.deepEqual(writes, ["PATCH"]);
});

test("stream starts play, manual labels override it and finals replace all prefixes", () => {
  const stream = { url: "https://www.twitch.tv/genesis", at: 50 };
  const live: Game = {
    ...g,
    threadName: channel.name,
    status: "locked",
    watch: { since: 1, stream },
  };
  assert.equal(marker({ ...g, status: "locked" }), "normal");
  assert.equal(
    marker({ ...live, watch: { ...live.watch!, delayed: true } }),
    "normal",
  );
  const title = "▶️ " + channel.name;
  for (const old of ["* Sim · ", "* Force Win · ", "▶️ ", "⛔ ", "✳️ ", "✅ "])
    assert.equal(markedTitle(live, old + channel.name), title);
  for (const plan of ["force", "sim"] as const) {
    const planned = setPlan(room(live), g.id, plan)!;
    const row = titleBoard(planned, "v").games[0];
    assert.equal(row.marker, plan);
    assert.equal(row.title, (plan === "force" ? "⛔️ " : "✳️ ") + channel.name);
    const reset = setPlan(planned, g.id, "normal")!;
    assert.equal(titleBoard(reset, "v").games[0].title, title);
    assert.equal(
      markedTitle({ ...final, watch: live.watch, threadPlan: plan }, row.title),
      "✅ " + channel.name,
    );
  }
});

test("camera survives title updates once, alongside each game status", () => {
  const title = safeTitle(final, channel, guild, bot, true)!;
  assert.equal(title, "✅ 🎥 " + channel.name);
  assert.equal(markedTitle(final, title, true), title);
  assert.equal(markedTitle(final, title), title);
  assert.equal(
    markedTitle({ ...g, threadPlan: "sim" }, title),
    "✳️ 🎥 " + channel.name,
  );
  assert.equal(
    markedTitle({ ...g, threadPlan: "force" }, title),
    "⛔️ 🎥 " + channel.name,
  );
  assert.equal(markedTitle(g, title), "🎥 " + channel.name);
  assert.equal(markedTitle(final, "🎥 ✅ 🎥 " + channel.name), title);
  assert.equal(
    safeTitle(
      final,
      { ...channel, thread_metadata: { archived: true } },
      guild,
      bot,
      true,
    ),
    null,
  );
});

test("confirmed kickoff replaces a proposal and yields to live, final or sim",()=>{
 const scheduled={...g,scheduledKickoffAt:new Date(Date.now()+3600000).toISOString()};
 const name=markedTitle(scheduled,channel.name,true);
 assert.equal(name,"🗓️ 🎥 "+channel.name);
 assert.equal(markedTitle(scheduled,name),name);
 assert.equal(markedTitle(g,name),"🎥 "+channel.name);
 assert.equal(markedTitle({...scheduled,threadPlan:"sim"},name),"✳️ 🎥 "+channel.name);
 assert.equal(markedTitle({...scheduled,watch:{since:0,stream:{url:"url",at:10}}},name),"▶️ 🎥 "+channel.name);
 assert.equal(markedTitle({...final,scheduledKickoffAt:scheduled.scheduledKickoffAt},name),"✅ 🎥 "+channel.name);
});
