import { test } from "node:test";
import assert from "node:assert/strict";
import { applyReview, reviewDynasty } from "../lib/dynasty";
import {
  buildWeekSummary,
  createSeasonDataFromDraft,
  formatWeekLabel,
  type SeasonData,
} from "../lib/season";
import { buildDiscordMessage } from "../lib/discordMessages";
import type {
  Game,
  LeagueResponse,
  MembersResponse,
  ScheduleResponse,
  StandingsResponse,
} from "cfb27-dynasty";

const stamp = "2029-10-01T12:00:00Z";
function fixture() {
  const teams = ["Baylor", "LSU", "Florida State", "California", "Houston"];
  const drafters = teams.map((_, i) => ({ id: i + 1, name: "Coach " + i }));
  const room: SeasonData = {
    ...createSeasonDataFromDraft("Demo", "source", {
      drafters,
      picks: teams.map((name, i) => ({
        item: { name },
        drafter: drafters[i].name,
      })),
    }),
    seasonYear: 2029,
    currentWeek: 1,
    readyPlayerIdsByWeek: { 1: [2], 0: [4] },
    discordTeamRoleIds: { LSU: "example" },
    extensionRequests: [
      {
        id: "e",
        status: "pending",
        playerId: 3,
        week: 1,
        requestedAt: stamp,
        requestedUntilDate: "2029-10-02",
      },
    ],
  };
  const base = { league_id: 4242, data_version: 9 };
  const period = {
    id: 19,
    season: 2029,
    season_text: "2029 Wk 0",
    first_seen_at: stamp,
    last_seen_at: stamp,
  };
  const league: LeagueResponse = {
    ...base,
    data: {
      league_id: 4242,
      season_text: period.season_text,
      calendar_year: 2029,
      name: "Demo",
      status: "active",
      last_sync_at: stamp,
      last_sync_status: "success",
      current_period: period,
      seasons: [2029],
    },
  };
  const members: MembersResponse = {
    ...base,
    period: { ...period },
    data: [...teams, "Georgia"].map((t, i) => ({
      user_id: i,
      team_key: i + 100,
      user_name: i === 5 ? "PC-SYNC-01" : "Member" + i,
      team_name: i === 3 ? "Cal" : t,
      role: "coach",
      online: false,
      ready_to_advance: i !== 1,
      opponent: "",
      game_result: "",
      recruiting_hours: 0,
      auto_pilot: i === 4 ? "On" : "Off",
      captured_at: stamp,
    })),
  };
  const side = (i: number) => ({
    team: members.data[i].team_name,
    team_key: 100 + i,
    user_id: i,
    score: 24 - i,
  });
  const game: Game = {
    key: 1,
    season: 2029,
    week: 0,
    displayed_week: "Week 0",
    played: false,
    kind: "user_vs_user",
    away: side(0),
    home: side(1),
    has_box_score: false,
    date: "",
    result: "",
    matchup: "",
    updated_at: stamp,
  };
  const schedule: ScheduleResponse = {
    ...base,
    season: 2029,
    data: [
      game,
      { ...game, key: 2, played: true, away: side(2), home: side(3) },
      { ...game, key: 3, home: side(5) },
      { ...game, key: 4, displayed_week: "Week 1", away: side(3) },
      { ...game, key: 5, kind: "user_vs_cpu", away: side(4) },
    ],
  };
  const standings: StandingsResponse = {
    ...base,
    period,
    data: [
      {
        name: "Baylor",
        team_key: 100,
        overall: 88,
        offense: 89,
        defense: 87,
        conference: "Big 12",
        user_controlled: true,
        nickname: "Bears",
        wins: 0,
        losses: 0,
        record: "",
        conference_record: "",
        points_for: 0,
        points_against: 0,
        rank: 0,
        prestige_stars: 3,
      },
    ],
  };
  const review = () =>
    reviewDynasty(
      room,
      formatWeekLabel(room.currentWeek),
      league,
      members,
      schedule,
      standings,
      4242,
      Date.parse(stamp),
    );
  return { room, league, members, schedule, standings, review };
}
const all = { ready: [1, 2, 3, 4, 5], ratings: true, schedule: true };
test("Week 0 loads once, skips tracker, CPU, finals and other weeks in the queue", () => {
  const { review, schedule } = fixture();
  schedule.data.push(schedule.data[0]);
  const r = review();
  assert.equal(r.week.games.length, 2);
  assert.deepEqual(r.queue, [{ away: "Baylor", home: "LSU", final: null }]);
  assert.equal(r.week.games[1].final, "22–21");
  assert.equal(r.week.games[1].home, "California");
});
test("manual check-ins, extensions, autopilot, draft claims and Discord mappings survive", () => {
  const { review, room } = fixture();
  const r = review();
  const after = applyReview(room, r, all);
  assert.deepEqual(after.readyPlayerIdsByWeek, { 0: [4], 1: [2, 1, 4] });
  assert.equal(after.players[0].overallRating, 88);
  assert.equal(after.sourceDraftId, room.sourceDraftId);
  assert.deepEqual(after.discordTeamRoleIds, room.discordTeamRoleIds);
  assert.deepEqual(after.extensionRequests, room.extensionRequests);
  assert.deepEqual(applyReview(after, r, all), after);
  assert.deepEqual(
    applyReview(room, r, { ready: [], ratings: false, schedule: false }),
    room,
  );
});
test("a played game cannot substitute for EA ready, ambiguous names cannot import", () => {
  const { members, room, review } = fixture();
  members.data[3].ready_to_advance = false;
  room.players.push({ id: 7, name: "Other", team: "Baylor" });
  assert.equal(review().queue.length, 0);
  assert.deepEqual(
    applyReview(room, review(), all).readyPlayerIdsByWeek[1],
    [2],
  );
});
test("wrong league, stale members, wrong year/week, failed or mixed snapshots fail closed", () => {
  for (const change of [
    (f: ReturnType<typeof fixture>) => f.league.league_id++,
    (f: ReturnType<typeof fixture>) =>
      (f.members.data[0].captured_at = "2028-10-01"),
    (f: ReturnType<typeof fixture>) => f.room.seasonYear++,
    (f: ReturnType<typeof fixture>) => f.room.currentWeek++,
    (f: ReturnType<typeof fixture>) => (f.room.periodLabel = "Week 9"),
    (f: ReturnType<typeof fixture>) =>
      (f.league.data.last_sync_status = "partial"),
    (f: ReturnType<typeof fixture>) => f.schedule.data_version++,
    (f: ReturnType<typeof fixture>) => f.members.period.id++,
  ]) {
    const f = fixture();
    change(f);
    assert.throws(f.review);
  }
});
test("mismatched standings cannot replace ratings", () => {
  const f = fixture();
  f.standings.data_version++;
  assert.equal(
    applyReview(f.room, f.review(), all).players[0].overallRating,
    undefined,
  );
});
test("only opted-in same-week Discord summaries include matchups and retain action buttons", () => {
  const { room, review } = fixture();
  const next = applyReview(room, review(), all);
  for (const type of ["summary", "reminder"] as const) {
    const message = buildDiscordMessage({
      type,
      seasonId: "sample",
      summary: buildWeekSummary(next, 1),
      periodHeading: "Week 0",
      pingEveryone: false,
    });
    assert.match(JSON.stringify(message), /Baylor at LSU/);
    assert.ok(message?.components?.length);
    assert.deepEqual(message?.allowed_mentions?.parse, []);
  }
  assert.equal(buildWeekSummary(room, 1).dynasty, undefined);
  assert.equal(
    buildWeekSummary({ ...next, currentWeek: 2 }, 2).dynasty,
    undefined,
  );
});
