import test from "node:test";
import assert from "node:assert/strict";
import { vagueKickoff, kickoffHint, hintCooldown } from "../lib/kickoffHint";
import { parseKickoffChat } from "../lib/kickoffTime";
import { pollKickoff } from "../lib/kickoffBot";
import type { SeasonData, GenesisPickMatchup } from "../lib/season";
const now = Date.parse("2026-12-24T21:00:00Z");
test("Availability questions, loose windows and time ranges need one kickoff", () => {
  for (const text of [
    "what’s tonight look like",
    "what's tonight look like?",
    "when are you free?",
    "what time works?",
    "how does tonight look?",
    "you around later?",
    "tonight?",
    "tomorrow afternoon",
    "I’m free after work",
    "between 8 and 10 tonight",
    "I can play 8-10 ET",
    "what's your schedule like?",
    "<@123456789012345678> can you play tomorrow?",
  ])
    assert.ok(vagueKickoff(text, now), text);
});
test("Keep normal conversation, unavailability, scores and exact times quiet", () => {
  for (const text of [
    "I can’t play tonight",
    "watching the game tonight",
    "great game tonight",
    "nice play",
    "what play was that?",
    "stream starts tonight",
    "we won 21-10",
    "21-10",
    "/schedule",
    "https://twitch.tv/test",
    "when does the league advance?",
    "830 tonight",
    "probably can around 10 est",
  ])
    assert.equal(vagueKickoff(text, now), false, text);
  for (const text of [
    "tonight at 8:30 PM ET",
    "tomorrow at 9 PM CT",
    "in 30 minutes",
  ]) {
    const time = parseKickoffChat(text, now);
    assert.ok(time && !time.choices, text);
    assert.equal(vagueKickoff(text, now), false);
  }
});
test("Only the matchup coaches can trigger a silent hint after the grace period, once per thread cooldown", async (t) => {
  const original = process.env.DISCORD_BOT_TOKEN;
  process.env.DISCORD_BOT_TOKEN = "fixture";
  t.after(() => {
    if (original === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = original;
  });
  t.mock.method(Date, "now", () => now);
  const threadId = "123456789012345678",
    guild = "234567890123456789",
    user = "345678901234567890";
  const g = {
    threadId,
    id: "g",
    awayTeam: "Baylor",
    homeTeam: "LSU",
    status: "open",
    seasonYear: 2029,
    seasonWeek: 6,
    watch: { since: now - 500000, kickoffSince: now - 500000 },
  } as GenesisPickMatchup;
  const room = {
    players: [
      { name: "A", team: "Baylor" },
      { name: "B", team: "LSU" },
    ],
    currentWeek: 6,
    seasonYear: 2029,
    genesisPicks: { matchups: [g] },
  } as SeasonData;
  const msg = {
    content: "what’s tonight look like",
    timestamp: new Date(now - 90000).toISOString(),
    type: 0,
    author: { id: user },
    id: "456789012345678901",
    channel_id: threadId,
  };
  let coach = "A",
    stored: number | undefined;
  const db = {
    storage: {
      from: () => ({
        list: () => ({ data: stored ? [{ name: "000000000001.json" }] : [] }),
        download: () => ({
          data: { text: () => JSON.stringify({ at: stored }) },
        }),
        upload: (path: string, b: Buffer) => {
          if (stored && path.endsWith("000000000001.json"))
            return { error: true };
          stored = JSON.parse(b.toString()).at;
          return { error: null };
        },
      }),
    },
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
            table === "seasons"
              ? { season_data: room }
              : table === "discord_links"
                ? { user_id: "u" }
                : { player_name: coach },
        };
      },
    }),
  } as unknown as Parameters<typeof pollKickoff>[0];
  let sent = 0;
  t.mock.method(globalThis, "fetch", async (url: string, opt: RequestInit) => {
    assert.ok(url.endsWith("/channels/" + threadId + "/messages"));
    assert.equal(opt.method, "POST");
    const body = JSON.parse(String(opt.body));
    assert.deepEqual(body, kickoffHint(msg.id));
    assert.deepEqual(body.allowed_mentions.parse, []);
    assert.equal(body.flags, 4096);
    sent++;
    return Response.json({ channel_id: threadId, id: "567890123456789012" });
  });
  const poll = (overrides = {}) =>
    pollKickoff(db, room, g, guild, [{ ...msg, ...overrides }], now);
  await poll({ timestamp: new Date(now - 15000).toISOString() });
  await poll({ author: { id: user, bot: true } });
  await poll({ edited_timestamp: msg.timestamp });
  coach = "spectator";
  await poll();
  coach = "A";
  g.scheduledKickoffAt = new Date(now + 90000).toISOString();
  await poll();
  delete g.scheduledKickoffAt;
  g.kickoffProposal = {
    status: "pending",
    at: new Date(now + 90000).toISOString(),
    last: "1",
    id: "1",
    votes: {},
    zone: "UTC",
    dirty: false,
    proposer: "away",
  };
  await poll();
  delete g.kickoffProposal;
  assert.equal(sent, 0);
  await Promise.all([poll(), poll()]);
  await poll();
  assert.equal(sent, 1);
  stored = now - hintCooldown + 1;
  await poll();
  assert.equal(sent, 1);
  stored = now - hintCooldown;
  await poll();
  assert.equal(sent, 2);
  assert.equal(g.kickoffProposal, undefined);
});
