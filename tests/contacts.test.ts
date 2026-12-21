import { test } from "node:test";
import assert from "node:assert/strict";
import { directory } from "../lib/coachDirectory";
import type { SeasonData } from "../lib/season";
import { GET } from "../app/api/genesis/contacts/route";
const sample = JSON.stringify([
  ["Coach A", "handle", "game", "Xbox", "Central", "Ace"],
  ["B", "other", "tag", "PS", "Pacific"],
  ["Former", "removed", "old", "PS", "Eastern"],
]);
const room = {
  players: [
    { name: "Ace", id: 1, team: "Baylor" },
    { name: "New", id: 2, team: "LSU" },
  ],
  currentWeek: 4,
  seasonYear: 2029,
  teamConferenceOverrides: { Baylor: "SEC" },
} as unknown as SeasonData;
test("Directory follows the site after transfers and matches linked handles without including former players", () => {
  const d = directory(room, new Map([[2, "Other"]]), sample);
  assert.equal(d.rows.length, 2);
  assert.equal(d.rows[0].tag, "game");
  assert.equal(d.rows[0].conference, "SEC");
  assert.equal(d.rows[1].platform, "PS");
  assert.equal(d.rows[1].zone, "Pacific");
  assert.doesNotMatch(JSON.stringify(d), /removed/);
});
test("Missing or conflicting coach matches never inherit another team's gamertag", async () => {
  assert.ok(
    directory(room, new Map([[1, "other"]]), sample).rows.every(
      (r) => r.tag === null,
    ),
  );
  assert.ok(
    directory(room, new Map([[2, "handle"]]), sample).rows.every(
      (r) => r.tag === null,
    ),
  );
  assert.equal((await GET(new Request("https://example.org"))).status, 401);
});

test("A verified current Dynasty username matches the tag on a transferred coach, not the old school", () => {
  const d = directory(room, new Map(), sample, new Map([["lsu", "TAG"]]));
  assert.equal(d.rows[1].platform, "PS");
  assert.equal(d.rows[1].zone, "Pacific");
});

test("An unmatched EA name stays separate from a console tag", () => {
  const d = directory(room, new Map(), sample, new Map([["lsu", "unlisted"]]));
  assert.equal(d.rows[1].dynastyName, "unlisted");
  assert.equal(d.rows[1].tag, null);
  assert.equal(d.rows[1].zone, null);
});
