import { test } from "node:test";
import assert from "node:assert/strict";
import { SEASON_STAGE_LABELS } from "../lib/season";
import {
  championshipWeek,
  filmWeekName,
  filmWindow,
  publication,
  readyForDelivery,
} from "../lib/filmWindow";
import { stage } from "../lib/filmBallot";

test("the current game week can collect, but its own ballot never publishes", () => {
  assert.equal(filmWindow(0).votingWeek, -1);
  assert.equal(filmWindow(1).votingWeek, -1);
  assert.equal(publication(0, 0), "unavailable");
  for (let game = 0; game <= championshipWeek; game++) {
    const league = game + 1;
    assert.equal(publication(league, game), "schedule");
    assert.equal(publication(league, game + 1), "unavailable");
    assert.equal(publication(league + 1, game), "publish");
    if (game >= 2) assert.equal(publication(league, game - 2), "archive");
    const b = { season: 2029, week: game, round: 0, sent: [] };
    const room = { seasonYear: 2029, currentWeek: league };
    assert(!readyForDelivery(b, room));
    assert(readyForDelivery(b, { ...room, currentWeek: league + 1 }));
    assert(
      readyForDelivery(
        { ...b, opened: 123 },
        { ...room, currentWeek: league + 2 },
      ),
    );
    assert(!readyForDelivery(b, { currentWeek: league + 1, seasonYear: 2030 }));
  }
});
test("title game has a final vote, offseason stages have none", () => {
  assert.equal(filmWeekName(0), "Week 0");
  assert.equal(championshipWeek, 20);
  assert.match(
    stage({ round: 0, pair: 0, week: championshipWeek }),
    /CFP National Championship/,
  );
  for (let i = championshipWeek + 2; i < SEASON_STAGE_LABELS.length; i++) {
    assert.deepEqual(filmWindow(i), {
      week: championshipWeek,
      votingWeek: championshipWeek,
      afterTitle: true,
    });
    assert.equal(publication(i, i - 1), "unavailable");
  }
  assert(
    readyForDelivery(
      { season: 2029, week: -1, round: 2, sent: [] },
      { seasonYear: 2029, currentWeek: 26 },
    ),
  );
});
