import { test } from "node:test";
import assert from "node:assert/strict";
import { changeRoster } from "../lib/coachJobs";
import { previousCoach } from "../lib/coachAt";
import { lineEvidence } from "../lib/lineForm";
import { GET, PUT } from "../app/api/genesis/roster/route";
import type { SeasonData, GenesisPickMatchup } from "../lib/season";
function room() {
  return {
    seasonTitle: "League",
    seasonYear: 2029,
    currentWeek: 4,
    players: [
      { id: 3, name: "Coach A", team: "Baylor", overallRating: 89 },
      { id: 1, name: "Coach B", team: "LSU" },
    ],
    readyPlayerIdsByWeek: { 3: [3], 4: [1, 3] },
    extensionRequests: [],
    discordTeamRoleIds: { Baylor: "1234" },
    genesisPicks: {
      matchups: [
        {
          seasonYear: 2029,
          seasonWeek: 3,
          awayTeam: "Baylor",
          homeTeam: "LSU",
          status: "settled",
          finalAwayScore: 24,
          finalHomeScore: 10,
        } as GenesisPickMatchup,
      ],
    },
  } as SeasonData;
}
test("Job changes keep identity and old results without transferring ratings or Discord roles", () => {
  const original = room();
  const next = changeRoster(original, {
    action: "move",
    id: 3,
    team: "Arizona",
  });
  assert.equal(next.players.length, 2);
  assert.equal(next.players[0].id, 3);
  assert.equal(next.players[0].overallRating, undefined);
  assert.deepEqual(next.readyPlayerIdsByWeek, original.readyPlayerIdsByWeek);
  assert.equal(next.discordTeamRoleIds?.Arizona, undefined);
  assert.equal(previousCoach(next, "Baylor", 2029, 2), "Coach A");
  assert.equal(previousCoach(next, "Arizona", 2029, 2), null);
  const replaced = changeRoster(next, {
    action: "add",
    name: "New",
    team: "Baylor",
  });
  assert.equal(lineEvidence(replaced).games[0].a, "coach a");
  assert.equal(replaced.coachEvents!.length, 2);
  assert.equal(original.players[0].team, "Baylor");
});
test("Deleting a coach retains past weeks, closed picks and prevents ID recycling", () => {
  const before = room();
  const after = changeRoster(before, { action: "delete", id: 3 });
  assert.deepEqual(after.readyPlayerIdsByWeek[4], [1]);
  assert.deepEqual(after.readyPlayerIdsByWeek[3], [3]);
  assert.equal(after.genesisPicks, before.genesisPicks);
  const hire = changeRoster(after, {
    action: "add",
    name: "New",
    team: "Baylor",
  });
  assert.equal(hire.players.at(-1)?.id, 4);
  assert.equal(hire.coachEvents?.[0].from, "Baylor");
  assert.equal(hire.coachEvents?.[0].label, "Week 3");
});
test("Roster conflicts and live lines stop edits, and completed week stays with former coach", () => {
  const r = room();
  assert.throws(() => changeRoster(r, { action: "move", id: 3, team: "LSU" }));
  assert.throws(() =>
    changeRoster(r, { action: "add", name: " COACH A ", team: "Arizona" }),
  );
  const game = r.genesisPicks!.matchups[0];
  game.seasonWeek = 4;
  game.status = "locked";
  assert.throws(() => changeRoster(r, { action: "delete", id: 3 }), /Settle/);
  game.status = "settled";
  const after = changeRoster(r, { action: "move", id: 3, team: "Arizona" });
  assert.equal(previousCoach(after, "Baylor", 2029, 3), "Coach A");
});
test("No anonymous roster access", async () => {
  for (const route of [GET, PUT])
    assert.equal((await route(new Request("https://example.org"))).status, 403);
});
