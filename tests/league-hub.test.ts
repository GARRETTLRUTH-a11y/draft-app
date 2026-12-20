import test from "node:test";
import assert from "node:assert/strict";
import { initial, example } from "../components/hub/sample";
import { applyReview } from "../lib/dynasty";
import {
  genesisAvailableBankroll,
  genesisBankrollRows,
  saveGenesisPick,
} from "../lib/pickLedger";
import type { GenesisPick, SeasonData } from "../lib/season";

const pick: GenesisPick = {
  discordUserId: "sample",
  discordUsername: "You",
  side: "away",
  wager: 25,
  pickedAt: "2029-10-10T15:00:00Z",
};
const [final, one, two] = initial.genesisPicks!.matchups;

test("sample picks share the Discord bankroll and survive a weekly sync", () => {
  const saved = saveGenesisPick(initial, one.id, pick);
  assert.ok(saved.ok);
  const room = applyReview(saved.seasonData, example(saved.seasonData), {
    ready: [1, 5],
    schedule: true,
    ratings: true,
  });
  assert.equal(genesisAvailableBankroll(room, "sample"), 475);
  assert.equal(
    genesisBankrollRows(room).find((r) => r.discordUserId === "sample")
      ?.bankroll,
    500,
  );
  assert.equal(saveGenesisPick(room, one.id, pick).ok, false);
  assert.equal(
    saveGenesisPick(room, two.id, { ...pick, wager: 476 }).ok,
    false,
  );
  assert.deepEqual(room.readyPlayerIdsByWeek[9], [2, 6, 1, 5]);
  assert.equal(initial.readyPlayerIdsByWeek[9].length, 2);
  assert.equal(genesisAvailableBankroll(initial, "sample"), 500);
});
test("invalid play-money stakes and closed lines are rejected", () => {
  for (const wager of [0, -1, 501, 0.5, NaN, Infinity])
    assert.equal(
      saveGenesisPick(initial, one.id, { ...pick, wager }).ok,
      false,
    );
  for (const status of ["locked", "settled", "voided"] as const) {
    const room: SeasonData = {
      ...initial,
      genesisPicks: { matchups: [{ ...final, status }] },
    };
    assert.equal(saveGenesisPick(room, final.id, pick).ok, false);
  }
});
test("standings reflect spread results and exclude voided picks", () => {
  assert.deepEqual(
    genesisBankrollRows(initial).map((r) => r.availableBankroll),
    [575, 535, 475],
  );
  const voided: SeasonData = {
    ...initial,
    genesisPicks: { matchups: [{ ...final, status: "voided" }] },
  };
  assert.ok(
    genesisBankrollRows(voided).every((r) => r.availableBankroll === 500),
  );
});
