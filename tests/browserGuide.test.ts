import test from "node:test";
import assert from "node:assert/strict";
import { embeddedBrowser, recentAttempts } from "../lib/browserGuide";
import { notice } from "../lib/browserAnnouncement";
import { gameDayChat } from "../lib/galleryDaily";
test("Warn only on recognizable embedded browsers, never standalone apps", () => {
  for (const ua of [
    "Discord/250 iPhone",
    "Android; wv) Chrome/130 Safari/537",
    "iPhone AppleWebKit/605 Mobile",
  ])
    assert.ok(embeddedBrowser(ua));
  for (const ua of [
    "iPhone AppleWebKit/605 Safari/603",
    "iPhone AppleWebKit/605 CriOS/115",
    "Android Chrome/123 Mobile Safari/537",
  ])
    assert.ok(!embeddedBrowser(ua));
  assert.ok(!embeddedBrowser("iPhone AppleWebKit/605 Mobile", true));
});
test("Two recent login attempts trigger help and old or malformed entries expire", () => {
  assert.deepEqual(
    recentAttempts("[1,999995,999998,999999,1000001]", 1000000),
    [999998, 999999],
  );
  assert.deepEqual(recentAttempts("[1,2]", 1000000), []);
  assert.deepEqual(recentAttempts("broken", 1000000), []);
});
test("Browser announcement targets one main chat with no mentions or private links", () => {
  const guild = "123456789012345678",
    chat = {
      id: "234567890123456789",
      name: "gameday-chat-⭐",
      guild_id: guild,
      type: 0,
    };
  assert.equal(gameDayChat(guild, [chat]), chat);
  assert.equal(gameDayChat(guild, [chat, chat]), undefined);
  assert.equal(gameDayChat(guild, [{ ...chat, type: 11 }]), undefined);
  assert.deepEqual(notice.allowed_mentions.parse, []);
  assert.ok(notice.enforce_nonce && notice.content.length < 2000);
  assert.doesNotMatch(notice.content, /@|invite=|token=/);
});
