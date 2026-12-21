import { test } from "node:test";
import assert from "node:assert/strict";
import { CFB_TEAMS } from "../lib/cfbTeams";
import { schoolLogoId } from "../lib/schoolLogos";
import { rosterCheck } from "../lib/playerWeek";

test("Each draft school maps to its own logo, unknown teams keep their name", () => {
  const ids = CFB_TEAMS.map((t) => schoolLogoId(t.name));
  assert.ok(ids.every((id) => id && Number.isSafeInteger(id)));
  assert.equal(new Set(ids).size, CFB_TEAMS.length);
  assert.equal(schoolLogoId("Baylor"), 239);
  assert.equal(schoolLogoId("Miami (FL)"), 2390);
  assert.equal(schoolLogoId("Miami (OH)"), 193);
  assert.equal(schoolLogoId("Michigan St."), schoolLogoId("Michigan State"));
  assert.equal(schoolLogoId("San José State"), schoolLogoId("San Jose State"));
  assert.equal(schoolLogoId("FCS Southeast"), undefined);
  assert.equal(schoolLogoId("https://example.test/logo"), undefined);
});
test("The roster controls player highlighting, independent of who has a logo", () => {
  const assigned = rosterCheck([
    { team: "Baylor" },
    { team: "California" },
    { team: "My school" },
    {},
  ]);
  assert.ok(assigned("Cal") && assigned("baylor") && assigned("My school"));
  assert.ok(!assigned("Cincinnati") && !assigned(""));
});
