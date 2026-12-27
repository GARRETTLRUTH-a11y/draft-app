import { test } from "node:test";
import assert from "node:assert/strict";
import { action, owned, type Event } from "../lib/kickoffEventPlan";
import type { GenesisPickMatchup as Game } from "../lib/season";
const at = Date.parse("2026-12-28T13:00:00Z");
const game = {
  status: "open",
  scheduledKickoffAt: new Date(at).toISOString(),
} as Game;
const event = {
  id: "1",
  creator_id: "bot",
  name: "🏈 A vs B",
  entity_type: 3,
  status: 1,
  scheduled_start_time: game.scheduledKickoffAt!,
  image: "abc",
  entity_metadata: { location: "https://discord.com/channels/server/thread" },
} satisfies Event;
test("event ownership and reschedules", () => {
  assert.ok(owned(event, "bot", "server", "thread"));
  assert.ok(!owned(event, "other", "server", "thread"));
  assert.equal(action(game, undefined, at - 60000), "create");
  assert.equal(action(game, event, at - 60000), "skip");
  assert.equal(
    action(
      { ...game, scheduledKickoffAt: new Date(at + 60000).toISOString() },
      event,
      at - 60000,
    ),
    "update",
  );
  assert.equal(
    action({ ...game, scheduledKickoffAt: undefined }, event, at - 60000),
    "close",
  );
  assert.equal(
    action({ ...game, scheduledKickoffAt: undefined }, undefined, at - 60000),
    "skip",
  );
});
test("kickoff alerts only for eligible games within the kickoff window", () => {
  assert.equal(
    action({ ...game, status: "locked" }, event, at + 10000),
    "notify",
  );
  assert.equal(
    action(
      { ...game, discordKickoff: { notified: game.scheduledKickoffAt } },
      event,
      at + 10000,
    ),
    "skip",
  );
  assert.equal(action(game, event, at + 121000), "skip");
  for (const change of [
    { cpuOnly: true },
    { status: "settled" },
    { status: "voided" },
    { threadPlan: "sim" },
    { threadPlan: "force" },
    { watch: { delayed: true } },
  ]) {
    assert.equal(action({ ...game, ...change } as Game, event, at), "close");
  }
});
