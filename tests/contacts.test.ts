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
import { PUT } from "../app/api/genesis/contacts/route";
import { updateProfile, revision, readProfile } from "../lib/contactEdits";
test("Contact edits follow a coach across jobs, preserve identity, and reset to automatic values", (t) => {
  const previous = process.env.GENESIS_CONTACT_KEY;
  process.env.GENESIS_CONTACT_KEY = "test only";
  t.after(() => {
    if (previous === undefined) delete process.env.GENESIS_CONTACT_KEY;
    else process.env.GENESIS_CONTACT_KEY = previous;
  });
  const changed = updateProfile(room, 1, {
    name: "New nickname",
    discord: "new.handle",
    tag: "new id",
    platform: "PS",
    zone: "Mountain",
    dynastyName: "EA name",
  });
  assert.notEqual(revision(changed), revision(room));
  assert.doesNotMatch(JSON.stringify(changed), /new.handle|new id/);
  assert.equal(changed.players[0].name, "Ace");
  const moved = {
    ...changed,
    players: [{ ...room.players[0], team: "Kansas" }, room.players[1]],
  };
  const d = directory(moved, new Map([[1, "handle"]]), sample);
  assert.equal(d.rows[0].name, "New nickname");
  assert.equal(d.rows[0].zone, "Mountain");
  assert.equal(d.rows[0].discord, "new.handle");
  assert.equal(d.rows[0].tag, "new id");
  assert.equal(d.rows[0].dynastyName, "EA name");
  assert.equal(d.rows[0].platform, "PS");
  assert.equal(d.rows[1].tag, null);
  const cleared = updateProfile(moved, 1, { tag: "" });
  assert.equal(readProfile(cleared, 1).tag, null);
  assert.equal(readProfile(cleared, 1).name, "New nickname");
  assert.equal(
    directory(updateProfile(cleared, 1, null), new Map(), sample).rows[0].tag,
    "game",
  );
});
test("Only commissioner can edit contact fields and only for active coaches", async () => {
  assert.equal(
    (await PUT(new Request("https://example.org", { method: "PUT" }))).status,
    403,
  );
  for (const changes of [
    { team: "LSU" },
    { name: " " },
    { platform: "Other" },
    { zone: "Mars" },
    { discord: "<@123>" },
    { tag: 42 },
  ])
    assert.throws(() => updateProfile(room, 1, changes), /contact|Check/);
  assert.throws(() => updateProfile(room, 99, {}), /active coach/);
});
