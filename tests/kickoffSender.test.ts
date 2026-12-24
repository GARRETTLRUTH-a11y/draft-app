import test from "node:test";
import assert from "node:assert/strict";
import { chooseZone, expire, kickoffCard, suggest, vote } from "../lib/kickoff";
import { recoverSender } from "../lib/kickoffBot";
import { parseKickoffChat, zones } from "../lib/kickoffTime";
import type { GenesisPickMatchup as Game, SeasonData } from "../lib/season";
const now = Date.parse("2026-12-24T21:05Z");
const id = "123456789012345678",
  thread = "234567890123456789",
  guild = "345678901234567890";
const away = { user: "456789012345678901", side: "away" } as const;
const home = { user: "567890123456789012", side: "home" } as const;
const game = {
  awayTeam: "California",
  homeTeam: "Illinois",
  status: "open",
  seasonYear: 2029,
  seasonWeek: 6,
  threadId: thread,
  watch: { kickoffSince: now - 1000 },
} as Game;
const chat = "probably can around 10 est";
const time = parseKickoffChat(chat, now)!;
test("A chat proposal counts once and only the opposite coach can finish scheduling", () => {
  const g = suggest(game, time, id, now, false, away);
  assert.equal(time.at, "2026-12-25T03:00:00.000Z");
  assert.equal(g.scheduledKickoffAt, undefined);
  assert.equal(g.kickoffProposal!.status, "pending");
  assert.deepEqual(Object.keys(g.kickoffProposal!.votes), ["away"]);
  assert.match(
    kickoffCard(g).content,
    /✅ California confirmed.*◯ Illinois waiting/,
  );
  assert.match(kickoffCard(g).content, /Illinois, tap/);
  assert.equal(g.kickoffProposal!.respondedAt, undefined);
  assert.equal(vote(g, "confirm", away.user, "away", id, id + "1", now), g);
  assert.equal(vote(g, "confirm", away.user, "home", id, id + "2", now), g);
  const done = vote(g, "confirm", home.user, "home", id, id + "3", now + 500);
  assert.equal(done.kickoffProposal!.status, "confirmed");
  assert.equal(done.scheduledKickoffAt, time.at);
  assert.equal(done.scheduledKickoffTimeZone, zones.ET);
  assert.equal(done.autoLockAtKickoff, true);
  assert.deepEqual(done.kickoffProposal!.respondedAt, { home: now + 500 });
  assert.deepEqual(kickoffCard(done).components, []);
});
test("Time zone choice confirms the sender only after the author resolves it", () => {
  const g = suggest(
    game,
    parseKickoffChat("10 tonight", now)!,
    id,
    now,
    false,
    home,
  );
  assert.deepEqual(g.kickoffProposal!.votes, {});
  assert.equal(vote(g, "confirm", away.user, "away", id, id + "1", now), g);
  assert.equal(chooseZone(g, "CT", away.user, "away", id + "1", now), g);
  const next = chooseZone(g, "ET", home.user, "home", id + "1", now);
  assert.equal(next.kickoffProposal!.at, time.at);
  assert.deepEqual(Object.keys(next.kickoffProposal!.votes), ["home"]);
  assert.equal(
    vote(next, "confirm", home.user, "away", id + "1", id + "2", now),
    next,
  );
  assert.equal(
    vote(next, "confirm", away.user, "away", id + "1", id + "2", now)
      .scheduledKickoffAt,
    time.at,
  );
});
test("A counteroffer starts with only the new sender and does not replace an agreed kickoff early", () => {
  const old = "2026-12-25T00:30:00.000Z";
  const g = suggest(
    { ...game, scheduledKickoffAt: old },
    time,
    id,
    now,
    true,
    away,
  );
  const alt = parseKickoffChat("9 PM EST", now)!;
  const changed = suggest(g, alt, id + "1", now, true, home);
  assert.deepEqual(Object.keys(changed.kickoffProposal!.votes), ["home"]);
  assert.equal(changed.scheduledKickoffAt, old);
  assert.equal(
    vote(changed, "confirm", away.user, "away", id, id + "2", now),
    changed,
  );
  assert.equal(
    vote(changed, "confirm", away.user, "away", id + "1", id + "2", now)
      .scheduledKickoffAt,
    alt.at,
  );
  const declined = vote(
    changed,
    "decline",
    away.user,
    "away",
    id + "1",
    id + "2",
    now,
  );
  assert.deepEqual(declined.kickoffProposal!.votes, {});
  assert.equal(declined.scheduledKickoffAt, old);
  assert.deepEqual(expire(changed, false, now).kickoffProposal!.votes, {});
});
test("Only a matching, unedited message by a verified coach can upgrade a waiting chat card", async (t) => {
  t.mock.method(Date, "now", () => now);
  const room = {
    seasonYear: 2029,
    currentWeek: 6,
    players: [
      { team: "California", name: "A" },
      { team: "Illinois", name: "B" },
    ],
  } as SeasonData;
  const db = {
    from: (table: string) => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle() {
        return {
          data:
            table === "discord_links"
              ? { user_id: "user" }
              : { player_name: "A" },
        };
      },
    }),
  } as unknown as Parameters<typeof recoverSender>[0];
  const legacy = {
    ...game,
    kickoffProposal: {
      ...suggest(game, time, id, now).kickoffProposal!,
      proposer: undefined,
      messageId: id + "9",
      dirty: false,
    },
  };
  const msg = {
    id,
    channel_id: thread,
    type: 0,
    timestamp: new Date(now).toISOString(),
    content: chat,
    author: { id: away.user },
  };
  const upgraded = await recoverSender(db, room, legacy, guild, [msg], now);
  assert.equal(upgraded.kickoffProposal!.messageId, id + "9");
  assert.equal(upgraded.kickoffProposal!.dirty, true);
  assert.deepEqual(Object.keys(upgraded.kickoffProposal!.votes), ["away"]);
  assert.equal(
    await recoverSender(db, room, upgraded, guild, [], now),
    upgraded,
  );
  for (const invalid of [
    { ...msg, edited_timestamp: msg.timestamp },
    { ...msg, content: "8 pm est" },
    { ...msg, author: { ...msg.author, bot: true } },
    { ...msg, channel_id: guild },
  ]) {
    const untouched = await recoverSender(
      db,
      room,
      legacy,
      guild,
      [invalid],
      now,
    );
    assert.deepEqual(untouched.kickoffProposal!.votes, {});
    assert.equal(untouched.kickoffProposal!.dirty, false);
  }
});
