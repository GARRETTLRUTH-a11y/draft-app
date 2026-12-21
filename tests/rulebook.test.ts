import { test } from "node:test";
import assert from "node:assert/strict";
import { chapters, matches } from "../lib/rulebook";
const file = {
  name: "rules.png",
  url: "https://example.org/rules.png",
  image: true,
  transcript:
    "GAMEPLAY\n• Fourth-down conversions\n• 5-play cooldown\n\nSCHEDULING\n• Advance every 48 hours",
};
const post = {
  id: "1",
  text: "## Streaming\nAway team streams.\n\n~~Earlier rule~~",
  files: [file],
  url: "https://discord.com",
  updated: "2026-12-21",
  pinned: true,
  embeddedImage: false,
};
const feed = { posts: [post], more: false, url: post.url };
test("Rules from Discord and images share the search index and retain source links", () => {
  const rows = chapters(feed).flatMap((c) => c.rules);
  assert.equal(rows.length, 5);
  assert.equal(rows.find((r) => matches(r, "4th DOWN"))?.file?.url, file.url);
  assert.equal(rows.filter((r) => matches(r, "5 play")).length, 1);
  assert.equal(
    rows.find((r) => matches(r, "48 hours"))?.section,
    "Scheduling & advances",
  );
  assert.equal(
    rows.find((r) => matches(r, "streams"))?.section,
    "Streaming & results",
  );
  assert.equal(rows.filter((r) => matches(r, "rules.png")).length, 3);
  assert.equal(rows.filter((r) => matches(r, "absent")).length, 0);
  assert.equal(new Set(rows.map((r) => r.number)).size, 5);
});
