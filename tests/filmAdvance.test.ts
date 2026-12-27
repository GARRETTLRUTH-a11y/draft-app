import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approve,
  closeOnAdvance,
  hours48,
  publicView,
  settle,
  status,
  vote,
  type Vault,
} from "../lib/filmBallot";
import {
  readyForDelivery,
  publication,
  championshipWeek,
} from "../lib/filmWindow";
const current = { seasonYear: 2029, currentWeek: 6 },
  next = { ...current, currentWeek: 7 };
function sample() {
  const s: Vault = {
    clips: ["a", "b", "c", "d"].map((id, i) => ({
      id,
      week: i < 2 ? 4 : 5,
      season: 2029,
      team: id,
      coach: id,
      title: id,
      digest: id,
      note: "",
      player: "",
      match: "",
    })),
    ballots: [],
  };
  approve(s, ["a", "b"], 2029, 4, false, 1);
  s.ballots[0].opened = 2;
  return s;
}
test("Week 4 stays open during Week 5 past 48 hours, weekly votes stop at advance", () => {
  const s = sample(),
    b = s.ballots[0],
    v = { id: 1, team: "z", name: "x" };
  const now = hours48 * 2;
  closeOnAdvance(s, current, now);
  assert.equal(status(b, now), "Open");
  vote(s, b.id, "b", v, now, undefined, current);
  assert.throws(() => vote(s, b.id, "a", v, now, undefined, next));
  assert.equal(publicView(s, v, false, now).ballots[0].totals, undefined);
  closeOnAdvance(s, next, now);
  closeOnAdvance(s, next, now + 99);
  assert.equal(b.winner, "b");
  assert.equal(b.closed, now);
  assert.throws(() => vote(s, b.id, "a", v, now + 1));
});
test("Early advance closes voting and releases only an approved shortlist", () => {
  const s = sample();
  s.ballots[0].votes = { 1: "a" };
  assert.equal(publicView(s, undefined, false, 5).clips.length, 2);
  assert.throws(() => approve(s, ["a", "d"], 2029, 5, true, 5));
  approve(s, ["c", "d"], 2029, 5, true, 5);
  const b = s.ballots[1];
  assert.equal(readyForDelivery(b, current), false);
  assert.equal(publicView(s, undefined, false, 6).ballots.length, 1);
  closeOnAdvance(s, next, 7);
  assert.equal(s.ballots[0].winner, "a");
  assert.equal(readyForDelivery(b, next), true);
  assert.equal(b.winner, undefined);
  b.opened = 8;
  closeOnAdvance(s, next, 9);
  assert.equal(status(b, 9), "Open");
});
test("Ties remain closed until commissioner selects a leader", () => {
  const s = sample(),
    b = s.ballots[0];
  b.votes = { 1: "a", 2: "b" };
  closeOnAdvance(s, next, 3);
  assert.equal(status(b, 4), "Closed");
  assert.equal(b.winner, undefined);
  assert.throws(() => settle(b, 4, "z"));
  settle(b, 4, "a");
  assert.equal(b.winner, "a");
});
test("Tournament clock preserved, title vote closes after End of Season", () => {
  const b = sample().ballots[0];
  b.round = 2;
  assert.equal(status(b, hours48 + 3), "Closed");
  assert.equal(publication(championshipWeek + 2, championshipWeek), "publish");
  assert.equal(publication(championshipWeek + 3, championshipWeek), "archive");
});
