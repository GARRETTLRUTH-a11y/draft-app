import test from "node:test";
import assert from "node:assert/strict";
import {
  addressesKickoff,
  kickoffAgreement,
  replyCandidate,
} from "../lib/kickoffReply";
import { suggest } from "../lib/kickoff";
import { pollKickoff } from "../lib/kickoffBot";
import { parseKickoffChat } from "../lib/kickoffTime";
import type { GenesisPickMatchup as Game, SeasonData } from "../lib/season";
import { PVP_PARENT_CHANNEL_ID as parent } from "../lib/discordPvpThreads";
const now = Date.parse("2026-12-24T21:00Z");
const id = "123456789012345678",
  card = "234567890123456789",
  thread = "345678901234567890",
  away = "456789012345678901",
  home = "567890123456789012",
  guild = "678901234567890123";
const base = {
  id: "g",
  awayTeam: "California",
  homeTeam: "Illinois",
  status: "open",
  seasonYear: 2029,
  seasonWeek: 6,
  threadId: thread,
  watch: { since: now - 300000, kickoffSince: now - 300000 },
} as Game;
const original = {
  id,
  author: { id: away },
  type: 0,
  channel_id: thread,
  timestamp: new Date(now - 90000).toISOString(),
  content: "tonight at 10 PM ET",
};
const reply = {
  ...original,
  id: "789012345678901234",
  author: { id: home },
  content: "Sounds good!",
  timestamp: new Date(now - 20000).toISOString(),
};
const offered = suggest(
  base,
  parseKickoffChat(original.content, now)!,
  id,
  now - 80000,
  false,
  { user: away, side: "away" },
);
const game = {
  ...offered,
  kickoffProposal: {
    ...offered.kickoffProposal!,
    messageId: card,
    dirty: false,
  },
};
const bot = {
  ...original,
  id: card,
  author: { id: guild, bot: true },
  timestamp: new Date(now - 60000).toISOString(),
  components: [{ components: [{ custom_id: "gko:confirm:" + id }] }],
};
test("Require a clear entire affirmative, never a condition or a question", () => {
  for (const s of [
    "sounds good",
    "That works!",
    "Yeah, sounds good to me 👍",
    "works for me",
    "That works for me.",
  ])
    assert.ok(kickoffAgreement(s), s);
  for (const s of [
    "sounds good?",
    "that works if I'm home",
    "sounds good but how about 9",
    "no",
    "👍",
    "ok",
    "that works tomorrow",
    "sounds good for the stream",
  ])
    assert.ok(!kickoffAgreement(s), s);
});
test("Adjacent answer or explicit reply to current card or original time only", (t) => {
  t.mock.method(Date, "now", () => now);
  const other = {
    ...original,
    id: "333333333333333333",
    content: "Can you stream?",
  };
  const direct = {
    ...reply,
    type: 19,
    message_reference: { message_id: card, channel_id: thread },
  };
  assert.ok(addressesKickoff(game, reply, [reply, bot]));
  assert.ok(addressesKickoff(game, reply, [reply, original]));
  assert.ok(addressesKickoff(game, direct, [direct, other, bot]));
  assert.ok(!addressesKickoff(game, reply, [reply, other, bot]));
  assert.ok(!addressesKickoff(game, direct, [direct, other, original]));
  assert.ok(
    !addressesKickoff(game, direct, [direct, { ...bot, components: [] }]),
  );
  assert.ok(!addressesKickoff(game, reply, [other, reply, original]));
  assert.ok(
    !addressesKickoff(game, direct, [
      direct,
      { ...bot, edited_timestamp: new Date(now).toISOString() },
    ]),
  );
  assert.ok(
    !replyCandidate(
      game,
      [{ ...reply, edited_timestamp: reply.timestamp }],
      now,
    ),
  );
  assert.ok(
    !replyCandidate(game, [{ ...reply, author: { id: home, bot: true } }], now),
  );
  assert.ok(
    !replyCandidate(
      game,
      [{ ...reply, timestamp: new Date(now - 400000).toISOString() }],
      now,
    ),
  );
  const floating = suggest(
    base,
    parseKickoffChat("10 tonight", now)!,
    id,
    now,
    false,
    { user: away, side: "away" },
  );
  assert.ok(!replyCandidate(floating, [reply], now));
});
test("Only the opposing coach schedules, one edited card, including a proposed change and fast same-poll replies", async (t) => {
  t.mock.method(Date, "now", () => now);
  const before = process.env.DISCORD_BOT_TOKEN;
  process.env.DISCORD_BOT_TOKEN = "fixture";
  t.after(() => {
    if (before === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = before;
  });
  let room = {
    players: [
      { name: "A", team: "California" },
      { name: "B", team: "Illinois" },
    ],
    currentWeek: 6,
    seasonYear: 2029,
    genesisPicks: { matchups: [game] },
  } as SeasonData;
  const db = {
    from(table: string) {
      const filters: Record<string, string> = {};
      return {
        eq(k: string, v: string) {
          filters[k] = v;
          return this;
        },
        select() {
          return this;
        },
        update(v: { season_data: SeasonData }) {
          room = v.season_data;
          return this;
        },
        maybeSingle() {
          return {
            data:
              table === "seasons"
                ? { season_data: room, updated_at: "2026-12-24T20:59Z" }
                : table === "discord_links"
                  ? { user_id: filters.discord_user_id }
                  : {
                      player_name:
                        filters.user_id === away
                          ? "A"
                          : filters.user_id === home
                            ? "B"
                            : "spectator",
                    },
          };
        },
      };
    },
  } as unknown as Parameters<typeof pollKickoff>[0];
  const writes: string[] = [];
  let fast = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, init: RequestInit = {}) => {
      if (url.endsWith("/" + parent))
        return Response.json({ id: parent, guild_id: guild });
      if (url.endsWith("/" + thread))
        return Response.json({
          id: thread,
          parent_id: parent,
          guild_id: guild,
          type: 11,
        });
      if (url.endsWith("?limit=25"))
        return Response.json(fast ? [reply, original] : [reply, bot, original]);
      assert.match(JSON.parse(String(init.body)).content, /Kickoff confirmed/);
      writes.push(init.method!);
      return Response.json({ id: card, channel_id: thread });
    },
  );
  const current = () => room.genesisPicks!.matchups[0];
  for (const user of [away, guild])
    await pollKickoff(
      db,
      room,
      current(),
      guild,
      [{ ...reply, author: { id: user } }],
      now,
    );
  assert.equal(current().scheduledKickoffAt, undefined);
  for (const g of [
    game,
    { ...game, scheduledKickoffAt: new Date(now + 3600000).toISOString() },
    base,
  ]) {
    room.genesisPicks!.matchups = [g];
    fast = g === base;
    await pollKickoff(
      db,
      room,
      g,
      guild,
      fast ? [original, reply] : [reply],
      now,
    );
    assert.equal(current().scheduledKickoffAt, game.kickoffProposal.at);
    assert.equal(current().kickoffProposal?.status, "confirmed");
    assert.equal(current().autoLockAtKickoff, true);
    assert.equal(current().kickoffScheduleMessageId, card);
    await pollKickoff(db, room, current(), guild, [reply], now);
  }
  assert.deepEqual(writes, ["PATCH", "PATCH", "POST"]);
});
