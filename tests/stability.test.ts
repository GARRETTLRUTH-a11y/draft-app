import test from "node:test";
import assert from "node:assert/strict";
import { stability, insertWatch, watchText } from "../lib/stability";
import {
  sealEdition,
  checkEdition,
  endLine,
  editionFooter,
} from "../lib/editionSeal";
import type { SchoolGradesResponse, StandingsResponse } from "cfb27-dynasty";
test("Coach stability uses national rank, current conference and excludes the midpoint", () => {
  const data = ["SEC", "Big Ten", "ACC", "Big 12", "MAC"].map(
    (conference, i) => ({ team_key: i + 1, name: "School" + i, conference }),
  );
  const standings = {
    league_id: 1,
    period: { season: 2029, id: 7 },
    data,
  } as StandingsResponse;
  const grades = {
    league_id: 1,
    period: { season: 2029, id: 7 },
    data: [
      {
        grade: "Coach Stability",
        rows: data.map((t) => ({ ...t, rank: t.team_key, letter: "C" })),
      },
    ],
  } as unknown as SchoolGradesResponse;
  const result = stability(grades, standings);
  assert.deepEqual(
    result?.teams.map((t) => t.rank),
    [4],
  );
  assert.match(watchText(result), /School3/);
  assert.equal(stability(null, standings), null);
  const posts = sealEdition([
    "# Week 6 preview\n**Jump to**",
    endLine + "\n## 🔗 League Links\n" + editionFooter("https://example.org"),
  ]);
  const next = insertWatch(posts, watchText(result))!;
  assert.ok(checkEdition(next));
  assert.equal(insertWatch(next, "duplicate"), null);
});
