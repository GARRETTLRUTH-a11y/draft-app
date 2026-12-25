import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approve,
  publicView,
  vote,
  hours48,
  settle,
  bracket,
  nextRound,
  status,
  type Vault,
} from "../lib/filmBallot";
import { receiptKind } from "../lib/discordReceipt";
function slate(n = 1): Vault {
  return {
    ballots: [],
    clips: Array.from({ length: n * 3 }, (_, i) => ({
      id: String(i),
      week: Math.floor(i / 3),
      team: "School" + i,
      coach: "Coach" + i,
      digest: "private",
      note: "secret",
      title: "Big stop",
      match: "Match",
      player: "Player",
      season: 2029,
    })),
  };
}
const coach = { id: 23, name: "Sam", team: "MyTeam" };
test("uploads, private notes and scheduled ballots stay invisible until release", () => {
  const s = slate(2);
  assert.equal(publicView(s, coach, false, 10).clips.length, 0);
  assert.throws(() => approve(s, ["0", "0"], 2029, 0, false, 5));
  assert.throws(() => approve(s, ["0", "3"], 2029, 0, false, 5));
  s.clips[2].rejected = true;
  assert.throws(() => approve(s, ["0", "2"], 2029, 0, false, 5));
  approve(s, ["0", "1"], 2029, 0, true, 5);
  const b = s.ballots[0];
  assert.equal(status(b, 8), "On Advance");
  assert.equal(publicView(s, coach, false, 10).ballots.length, 0);
  assert.equal(publicView(s, coach, true, 10).clips.length, 6);
  assert.throws(() => vote(s, b.id, "1", coach, 8));
  b.opened = 10;
  assert.equal(publicView(s, coach, false, 12).clips.length, 2);
  assert.doesNotMatch(
    JSON.stringify(publicView(s, coach, false, 12)),
    /private|secret/,
  );
  assert.throws(() => approve(s, ["0", "1"], 2029, 0, false, 11));
});
test("one cross-platform vote per coach, no self-votes, unapproved plays, or early results", () => {
  const s = slate();
  approve(s, ["0", "1"], 2029, 0, false, 10);
  const b = s.ballots[0];
  b.opened = 12;
  b.channel = "correct";
  assert.equal(
    receiptKind({ type: 3, data: { custom_id: "film:2029w0:1" } }),
    "film vote",
  );
  assert.throws(() => vote(s, b.id, "0", undefined, 20));
  assert.throws(() => vote(s, b.id, "0", { ...coach, team: "School0" }, 20));
  assert.throws(() => vote(s, b.id, "0", { ...coach, name: "Coach0" }, 20));
  assert.throws(() => vote(s, b.id, "2", coach, 20));
  assert.throws(() => vote(s, b.id, "0", coach, 20, "wrong"));
  vote(s, b.id, "0", coach, 20, "correct");
  vote(s, b.id, "1", coach, 22);
  assert.deepEqual(b.votes, { "23": "1" });
  assert.equal(publicView(s, coach, true, 30).ballots[0].totals, undefined);
  assert.equal(publicView(s, undefined, false, 30).ballots[0].mine, undefined);
  assert.throws(() => settle(b, 33));
  assert.throws(() => vote(s, b.id, "0", coach, 12 + hours48));
  settle(b, 12 + hours48);
  assert.equal(b.winner, "1");
  assert.throws(() => settle(b, 12 + hours48, "0"));
});
test("ties remain hidden for a commissioner decision among tied nominees only", () => {
  const s = slate();
  approve(s, ["0", "1", "2"], 2029, 0, false, 5);
  const b = s.ballots[0];
  b.opened = 6;
  b.votes = { "1": "0", "2": "1" };
  const now = 9 + hours48;
  settle(b, now);
  assert.equal(b.winner, undefined);
  assert.equal(publicView(s, coach, false, now).ballots[0].totals, undefined);
  assert.throws(() => settle(b, now, "2"));
  settle(b, now, "0");
  assert.ok(b.tieBreak);
});
test("all qualifying weeks advance through a reviewed bracket including byes and preliminary rounds", () => {
  for (const n of [2, 3, 5, 8, 13, 16, 17, 20]) {
    const s = slate(n);
    for (let w = 0; w < n; w++) {
      approve(s, [String(3 * w), String(3 * w + 1)], 2029, w, false, 5);
      const b = s.ballots.at(-1)!;
      b.opened = 8;
      b.winner = b.ids[0];
      b.announced = true;
    }
    let count = 0;
    for (let draw = nextRound(s, 2029); draw; draw = nextRound(s, 2029)) {
      assert.throws(() => bracket(s, 2029, "bad", 8));
      bracket(s, 2029, JSON.stringify(draw), 8);
      assert.equal(nextRound(s, 2029), undefined);
      for (const b of s.ballots.filter((b) => !b.winner)) {
        count++;
        b.opened = 10;
        b.winner = b.ids[0];
        b.announced = true;
      }
    }
    assert.equal(count, n - 1);
    assert.equal(s.ballots.at(-1)?.round, 2);
  }
});
