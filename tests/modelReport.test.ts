import { test } from "node:test";
import assert from "node:assert/strict";
import { modelReport, reportSummary } from "../lib/modelReport";
import type { SeasonData, GenesisPickMatchup as Game } from "../lib/season";
function game(
  week: number,
  awayLine: number,
  model: number | undefined,
  a: number,
  h: number,
  school = "Baylor",
) {
  return {
    seasonYear: 2029,
    seasonWeek: week + 1,
    awayTeam: school,
    homeTeam: "LSU",
    status: "settled",
    awayLine,
    modelAwayLine: model,
    finalAwayScore: a,
    finalHomeScore: h,
    picks: { private: { discordUserId: "private" } },
  } as unknown as Game;
}
const room = (...matchups: Game[]) =>
  ({
    seasonYear: 2029,
    currentWeek: 4,
    genesisPicks: { matchups },
  }) as SeasonData;
test("Model and posted margins use signed lines and identical samples, with ties and missing quotes kept separate", () => {
  const r = room(
    game(0, -7, -2, 28, 21),
    game(1, 4, 6, 21, 24),
    game(2, -3, 0, 20, 27),
    game(3, 0, undefined, 30, 20),
  );
  const before = structuredClone(r);
  const d = modelReport(r);
  assert.deepEqual(r, before);
  assert.equal(d.weeks[0].push, 1);
  assert.equal(d.weeks[1].dogs, 1);
  assert.equal(d.weeks[1].straight, 1);
  assert.equal(d.weeks[2].straight, 0);
  assert.equal(d.weeks[3].even, 1);
  assert.equal(d.weeks[3].error, null);
  assert.equal(d.season.error, 5);
  assert.equal(d.season.approvedError, 11 / 3);
  assert.equal(d.season.right, 2);
  assert.equal(d.season.calls, 2);
  assert.equal(d.season.within, 1);
  assert.equal(d.season.sample, 3);
  assert.equal(
    d.season.trends.find((t) => t.school === "Baylor")!.delta,
    1 / 3,
  );
  assert.equal(d.season.trends.find((t) => t.school === "LSU")!.delta, -1 / 3);
  assert.doesNotMatch(JSON.stringify(d), /private|discordUserId/);
  assert.deepEqual(reportSummary(d.weeks[0]).slice(0, 1), [
    "Favorites 0–0–1 ATS",
  ]);
});
test("Week 0 to Week 1 rolls forward without regrading, duplicates or counting voids, CPU*, pending and future matchups", () => {
  const g = game(0, -3, -5, 21, 14),
    next = game(1, 2, 1, 13, 24);
  const r = room(
    g,
    next,
    { ...g, status: "voided" },
    { ...g, status: "locked", awayTeam: "SMU" },
    { ...g, awayTeam: "Houston" },
    { ...g, seasonYear: 2028 },
  );
  r.cpuTerms = [{ team: "Houston", season: 2029, from: 1 }];
  r.currentWeek = 1;
  const start = modelReport(r);
  assert.equal(start.weeks.length, 1);
  assert.equal(start.season.pending, 1);
  assert.equal(start.season.excluded, 2);
  assert.equal(start.season.favorites, 1);
  r.currentWeek++;
  const later = modelReport(r);
  assert.deepEqual(start.weeks[0], later.weeks[0]);
  assert.equal(later.season.favorites, 2);
  assert.equal(later.weeks[1].rows[0].cover, "LSU");
  next.status = "voided";
  assert.equal(modelReport(r).season.rows.length, 1);
  assert.equal(modelReport(room(g, g)).season.rows.length, 0);
  assert.equal(
    modelReport(room({ ...g, seasonWeek: undefined, stage: "Week 0" })).weeks[0]
      .sample,
    1,
  );
});
