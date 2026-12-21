import test from "node:test";
import assert from "node:assert/strict";
import { buildGenesisLine, withGenesisAwayLine } from "../lib/genesisLines";
import { coachForm, lineEvidence, type LineSnapshot } from "../lib/lineForm";
import type { GenesisHistoricalGame, SeasonData } from "../lib/season";

const names = ["Baylor", "LSU", "TCU", "SMU", "Houston", "Ohio"];
const players = names.map((team, id) => ({
  team,
  id,
  name: "Coach " + team,
  overallRating: 85,
  offenseRating: 85,
  defenseRating: 85,
}));
function result(
  a: number,
  b: number,
  margin: number,
  week = 1,
): GenesisHistoricalGame {
  return {
    id: [a, b, week].join("/"),
    sourceMessageId: "m",
    sourceChannelId: "c",
    seasonYear: 2029,
    stage: "Week " + week,
    teamA: names[a],
    teamB: names[b],
    scoreA: 30 + margin,
    scoreB: 30,
    gameType: "pvp",
  };
}
function room(...games: GenesisHistoricalGame[]) {
  return {
    players,
    seasonYear: 2029,
    currentWeek: 5,
    genesisHistory: { games },
  } as SeasonData;
}
const line = (r: SeasonData, neutral = true) =>
  buildGenesisLine(r, "Baylor", "LSU", neutral);
const margin = (r: SeasonData) => line(r).calculation.finalAwayMargin;
test("Small venue and ratings edges, symmetric rounding, missing values and commissioner override", () => {
  const r = room();
  assert.equal(margin(r), 0);
  assert.equal(line(r, false).displayLine, "LSU -1.0");
  r.players = players.map((p, i) => (i ? p : { ...p, overallRating: 90 }));
  assert.equal(margin(r), 1.5);
  assert.equal(
    buildGenesisLine(r, "LSU", "Baylor", true).calculation.finalAwayMargin,
    -1.5,
  );
  r.players[0].overallRating = undefined;
  assert.equal(margin(r), 0);
  assert.equal(withGenesisAwayLine(line(r), -4.5).displayLine, "Baylor -4.5");
  assert.equal(line(r).confidence, "Low");
});
test("Opponent schedule distinguishes equal records and margins", () => {
  const flat = [result(0, 2, 7), result(1, 3, 7)];
  assert.equal(margin(room(...flat)), 0);
  const games = [...flat, result(2, 4, 17, 2), result(3, 5, -17, 2)];
  const r = room(...games);
  assert.ok(margin(r) > 0);
  assert.equal(margin(room(...games.reverse())), margin(r));
  assert.equal(
    buildGenesisLine(r, "LSU", "Baylor", true).calculation.finalAwayMargin,
    -margin(r),
  );
});
test("Shared rivals, direct meetings, recency and blowout protection", () => {
  const r = room(result(0, 2, 21), result(1, 2, -7, 2), result(0, 1, 20, 3));
  const l = line(r);
  assert.ok(l.calculation.teamFormComponent > 0);
  assert.ok(l.calculation.directPvpComponent > 0);
  assert.equal(l.historyGamesUsed, 3);
  assert.ok(margin(r) > 5);
  assert.equal(margin(room(result(0, 1, 80))), margin(room(result(0, 1, 21))));
  assert.ok(
    margin(room(result(0, 1, 14, 3))) > margin(room(result(0, 1, 14, 0))),
  );
  assert.equal(margin(room(result(0, 1, 14, 4), result(0, 1, 14, 5))), 0);
});
test("Coach history follows identified coaches across transfers, never the former school alone", () => {
  const past = {
    ...result(4, 5, 21),
    seasonYear: 2028,
    playerA: "Coach Baylor",
    playerB: "Coach LSU",
  };
  assert.ok(margin(room(past)) > 0);
  assert.ok(margin(room(past)) < margin(room(result(0, 1, 21))));
  assert.equal(margin(room({ ...result(0, 1, 21), seasonYear: 2028 })), 0);
});
test("CPU wins add nothing, CPU losses are small and capped, autopilot is never PvP", () => {
  const cpu = (m: number, w: number) => ({
    ...result(0, 2, m, w),
    teamB: "CPU School",
    gameType: "cpu" as const,
  });
  assert.equal(margin(room(cpu(30, 3))), 0);
  assert.equal(margin(room(cpu(-21, 3))), -0.5);
  assert.equal(margin(room(...[0, 1, 2, 3].map((w) => cpu(-9, w)))), -1.5);
  const r = room(result(0, 4, -14, 3));
  r.cpuTerms = [{ team: "Houston", from: 4, season: 2029 }];
  assert.equal(line(r).historyGamesUsed, 0);
  assert.equal(margin(r), -0.5);
});
function snapshot() {
  const side = (id: number, score: number) => ({
    team: names[id],
    team_key: id,
    user_id: id,
    score,
  });
  return {
    league: {
      league_id: 1,
      data_version: 2,
      data: { current_period: { season: 2029 }, season_text: "Week 4" },
    },
    members: {
      league_id: 1,
      data_version: 2,
      data: players.map((p) => ({
        team_key: p.id,
        user_id: p.id,
        team_name: p.team,
        user_name: p.name,
      })),
    },
    schedule: {
      league_id: 1,
      data_version: 2,
      season: 2029,
      data: [
        {
          season: 2029,
          displayed_week: "Week 1",
          kind: "user_vs_user",
          played: true,
          away: side(0, 31),
          home: side(1, 21),
        },
      ],
    },
  } as unknown as LineSnapshot;
}
test("Verified API beats duplicate recaps, invalid or voided games are excluded and previews leave the book untouched", () => {
  const r = room(result(1, 0, -10)),
    snap = snapshot();
  const matched = {
    awayTeam: "Baylor",
    homeTeam: "LSU",
    seasonYear: 2029,
    seasonWeek: 2,
    finalAwayScore: 31,
    finalHomeScore: 21,
    status: "settled",
    awayLine: -7.5,
  };
  r.genesisPicks = { matchups: [matched] } as SeasonData["genesisPicks"];
  const before = JSON.stringify(r);
  const ev = lineEvidence(r, snap);
  assert.equal(ev.games.length, 1);
  assert.equal(coachForm(ev, "Coach Baylor", "Coach LSU").meetings, 1);
  assert.equal(lineEvidence(r, snap, 1).games.length, 0);
  assert.equal(JSON.stringify(r), before);
  matched.status = "voided";
  assert.equal(lineEvidence(r, snap).games.length, 0);
  matched.status = "settled";
  snap.schedule.data[0].away.user_id = 99;
  assert.equal(lineEvidence(r, snap).games.length, 0);
  snap.schedule.data[0].away.user_id = 0;
  const g = snap.schedule.data[0];
  snap.schedule.data.push({ ...g, away: { ...g.away, score: 10 } });
  assert.equal(lineEvidence(r, snap).games.length, 0);
});
