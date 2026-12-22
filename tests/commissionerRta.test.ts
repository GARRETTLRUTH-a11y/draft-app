import test from "node:test";
import assert from "node:assert/strict";
import { GET, PUT } from "../app/api/genesis/checkins/route";
import { initial } from "../components/hub/sample";
import {
  editCheckIn,
  checkInBoard,
  type StatusEdit,
} from "../lib/commissionerRta";
import { setReadySource } from "../lib/season";
const room = {
  ...initial,
  seasonYear: 2029,
  currentWeek: 4,
  readyPlayerIdsByWeek: { 3: [1], 4: [2] },
  readySourcesByWeek: { 4: { 2: "Discord" as const } },
  players: [
    { name: "Sam", team: "Baylor", id: 1 },
    { name: "Alex", team: "SMU", id: 2 },
  ],
};
const edit: StatusEdit = {
  player: 1,
  team: "Baylor",
  year: 2029,
  stage: 4,
  field: "ready",
  enabled: true,
  version: "v1",
};
test("Commissioner mark and clear touch just one coach and week and retain other sources", () => {
  const next = editCheckIn(room, "v1", edit)!;
  assert.deepEqual(next.readyPlayerIdsByWeek, { 3: [1], 4: [2, 1] });
  assert.equal(next.readySourcesByWeek?.[4][1], "Commissioner");
  const clear = editCheckIn(next, "v2", {
    ...edit,
    version: "v2",
    enabled: false,
  })!;
  assert.deepEqual(clear.readyPlayerIdsByWeek, room.readyPlayerIdsByWeek);
  assert.deepEqual(clear.readySourcesByWeek, room.readySourcesByWeek);
  assert.equal(clear.genesisPicks, room.genesisPicks);
  assert.equal(checkInBoard(clear, "v3").room.genesisPicks, undefined);
});
test("Status edits reject old weeks, concurrent changes, unsupported fields, roster moves and CPU check-ins", () => {
  for (const change of [
    { year: 2028 },
    { stage: 3 },
    { player: 2 },
    { version: "old" },
    { team: "SMU" },
    { enabled: "true" },
    { field: "name" },
  ]) {
    assert.equal(
      editCheckIn(room, "v1", { ...edit, ...change } as StatusEdit),
      null,
    );
  }
  assert.equal(
    editCheckIn(
      { ...room, cpuTerms: [{ team: "Baylor", from: 4, season: 2029 }] },
      "v1",
      edit,
    ),
    null,
  );
  assert.equal(
    editCheckIn(setReadySource(room, 1, 4, "Website"), "v1", edit),
    null,
  );
  for (const field of ["onVacation", "noResponse24h"] as const) {
    const flagged = editCheckIn(room, "v1", { ...edit, field })!;
    assert.equal(flagged.players[0][field], true);
    assert.equal(flagged.readyPlayerIdsByWeek, room.readyPlayerIdsByWeek);
  }
});
test("Check-in management rejects unsigned reads and writes", async () => {
  const request = new Request("https://site.test/api/genesis/checkins");
  assert.equal((await GET(request)).status, 403);
  assert.equal((await PUT(request)).status, 403);
});
