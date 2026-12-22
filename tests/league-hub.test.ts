import { leagueReturnUrl } from "../lib/leagueNavigation";
import {
  discordThread,
  gameStatus,
  schedule,
  thisWeek,
} from "../lib/playerWeek";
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

test("Weekly actions separate available lines from saved picks, own games and closed lines", () => {
  assert.equal(gameStatus(one, "Baylor", "sample"), "open");
  assert.equal(gameStatus(one, "LSU", "sample"), "own");
  assert.equal(gameStatus(one, "Tennessee"), "own");
  assert.equal(
    gameStatus({ ...one, picks: { sample: pick } }, "Baylor", "sample"),
    "saved",
  );
  assert.equal(gameStatus({ ...one, status: "locked" }, "LSU"), "locked");
  assert.equal(gameStatus(final, "Baylor"), "settled");
});
test("Week filters respect internal week numbers, including old Discord thread titles", () => {
  assert.ok(thisWeek(initial, one));
  assert.ok(!thisWeek(initial, { ...one, seasonWeek: 8 }));
  assert.ok(!thisWeek(initial, { ...one, seasonYear: 2028 }));
  assert.ok(
    thisWeek(initial, {
      ...one,
      seasonWeek: undefined,
      stage: "",
      threadName: "LSU @ Tennessee (Week 8, 2029)",
    }),
  );
});
test("The slate merges the API and Discord, preserving scores and excluding old and voided lines", () => {
  const room: SeasonData = {
    ...initial,
    genesisPicks: {
      matchups: [
        one,
        { ...two, status: "voided" },
        { ...final, seasonWeek: 7 },
      ],
    },
  };
  const rows = schedule(room, [
    { away: "Tennessee", home: "LSU", final: "17–28" },
    { away: "Baylor", home: "Cincinnati", final: null },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].pvp, false);
  assert.equal(rows[1].pvp, true);
  assert.equal(rows[1].match?.id, one.id);
  assert.equal(rows[1].final, "28–17");
});
test("Discord links target only valid league threads and reject the testing server", () => {
  const guild = "123456789123456789",
    thread = "987654321987654321",
    message = "123456789123456788";
  const base = "https://discord.com/channels/" + guild + "/" + thread;
  assert.equal(discordThread(guild, thread, message), base + "/" + message);
  assert.equal(discordThread(guild, thread, "invalid"), base);
  assert.equal(discordThread(guild, "../test"), null);
  assert.equal(discordThread(undefined, thread), null);
  assert.equal(discordThread("1584385921405554800", thread), null);
});

test("External sign-in keeps league destinations separate from authentication fragments", () => {
  const origin = "https://example.test";
  assert.equal(
    leagueReturnUrl("/#picks/mine", origin),
    origin + "/?leagueSection=picks%2Fmine",
  );
  assert.equal(
    leagueReturnUrl("/season/room/test?view=player#extension", origin),
    origin + "/season/room/test?view=player&leagueSection=extension",
  );
  assert.equal(
    leagueReturnUrl("/commissioner", origin),
    origin + "/commissioner",
  );
  assert.equal(
    leagueReturnUrl("/commissioner#rules", origin),
    origin + "/commissioner?leagueSection=rules",
  );
  assert.equal(leagueReturnUrl("//other.example/#draft", origin), origin + "/");
});
