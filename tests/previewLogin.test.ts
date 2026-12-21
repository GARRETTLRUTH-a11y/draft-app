import { test } from "node:test";
import assert from "node:assert/strict";
import { destination } from "../lib/previewLogin";
test("Preview login preserves league routes and rejects outside and legacy destinations", () => {
  for (const path of [
    "/coach",
    "/",
    "/#discord",
    "/sportsbook",
    "/commissioner",
    "/#lines",
  ])
    assert.equal(destination(path), path);
  for (const path of [
    null,
    "//example.com",
    "/create",
    "/season/room/123",
    "/login/callback",
    "/coach?redirect=//example.com",
    "https://example.com",
    "/\\example.com",
  ])
    assert.equal(destination(path), "/coach");
});
