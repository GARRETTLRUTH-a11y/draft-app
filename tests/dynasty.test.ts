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

import { weeklyReport } from "../lib/weeklyReport";
import { GET } from "../app/api/genesis/preview/route";
import { GET as scheduledGet } from "../app/api/genesis/preview/scheduled/route";
import { proxy } from "../proxy";
import { NextRequest } from "next/server";

test("weekly digest separates holds, manual checks and new readiness without mutations", () => {
  const { room, review, members } = fixture();
  members.data[0].ready_to_advance = false;
  const saved = structuredClone(room);
  const result = weeklyReport(review());
  assert.equal(result.ready, 1);
  assert.equal(result.additions, 1);
  assert.equal(result.holds, 2);
  assert.equal(result.waiting, 1);
  assert.equal(result.finals, 1);
  assert.equal(result.newLines, 1);
  assert.match(result.draft, /Waiting on Baylor\n/);
  assert.doesNotMatch(result.draft, /Extension|Vacation|Autopilot|@/);
  assert.deepEqual(room, saved);
});

test("preview isolates the commissioner, schedule and legacy paths and reads only GET feeds", async () => {
  const original = { ...process.env },
    realFetch = global.fetch;
  try {
    Object.assign(process.env, {
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "preview/genesis-dynasty-sync",
      GENESIS_ROOM_ID: "sample",
      GENESIS_LEAGUE_ID: "4242",
      DYNASTY_API_KEY: "fixture-league",
      CRON_SECRET: "fixture-cron",
      SUPABASE_SERVICE_ROLE_KEY: "fixture-server",
      NEXT_PUBLIC_SUPABASE_URL: "https://sample.invalid",
    });
    const f = fixture();
    f.league.data.last_sync_at = new Date().toISOString();
    for (const member of f.members.data)
      member.captured_at = f.league.data.last_sync_at;
    const data: Record<string, unknown> = {
      "/v1/league": f.league,
      "/v1/members": f.members,
      "/v1/schedule": f.schedule,
      "/v1/standings": f.standings,
    };
    const reads: string[] = [];
    let owner = false;
    global.fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      assert.equal(request.method, "GET");
      if (url.host === "sample.invalid") {
        if (url.pathname === "/auth/v1/user")
          return Response.json({ id: owner ? "owner" : "other" });
        assert.equal(url.pathname, "/rest/v1/seasons");
        assert.equal(url.searchParams.get("id"), "eq.sample");
        assert.equal(url.searchParams.get("select"), "season_data");
        return Response.json(
          url.searchParams.get("user_id") === "eq.other"
            ? []
            : [{ season_data: f.room }],
        );
      }
      assert.equal(url.host, "dynasty.prestonchoate.dev");
      assert.equal(
        request.headers.get("authorization"),
        "Bearer fixture-league",
      );
      assert.equal(request.redirect, "error");
      reads.push(url.pathname);
      return Response.json(data[url.pathname]);
    };
    const get = (token = "", cron = false) =>
      (cron ? scheduledGet : GET)(
        new Request(
          "https://example.invalid/api/genesis/preview" +
            (cron ? "/scheduled" : ""),
          { headers: token ? { authorization: "Bearer " + token } : {} },
        ),
      );
    assert.equal((await get()).status, 401);
    assert.equal((await get("coach", true)).status, 401);
    assert.equal((await get("coach")).status, 403);
    assert.equal(reads.length, 0);
    owner = true;
    const valid = await get("owner");
    const body = await valid.json();
    assert.equal(valid.status, 200, JSON.stringify(body.error));
    assert.equal(body.summary.additions, 2);
    assert.doesNotMatch(
      JSON.stringify(body),
      /fixture-|discordTeamRoleIds|user_id|PC-SYNC/,
    );
    assert.deepEqual(reads.sort(), Object.keys(data).sort());
    assert.deepEqual(await (await get("fixture-cron", true)).json(), {
      ok: true,
    });
    f.league.league_id++;
    assert.equal((await get("owner")).status, 422);
    for (const path of [
      "discord/send",
      "cron/season-reminders",
      "genesis/finalize",
      "genesis/dynasty",
      "genesis/preview",
    ]) {
      assert.equal(
        proxy(
          new NextRequest("https://example.invalid/api/" + path, {
            method: "POST",
          }),
        ).status,
        403,
      );
    }
    process.env.VERCEL_GIT_COMMIT_REF = "somewhere-else";
    assert.equal((await get("owner")).status, 404);
    process.env.VERCEL_ENV = "production";
    assert.equal((await get("fixture-cron", true)).status, 404);
  } finally {
    global.fetch = realFetch;
    process.env = original;
  }
});

import { buildWeeklyPreview } from "../lib/weeklyPreview";
import { recordCheck } from "../lib/weeklyHistory";

const project = (f: ReturnType<typeof fixture>) =>
  buildWeeklyPreview(f.room, f, 4242, Date.parse(stamp));
test("new week projection starts clean, retains the old room, and separates previous finals", () => {
  const f = fixture();
  f.room.advanceWindow = { date: "2029-10-01", startHour: 18, endHour: 20 };
  f.room.readyPlayerIdsByWeek[2] = [2, 5];
  f.room.extensionRequests.push({ ...f.room.extensionRequests[0], week: 2 });
  const original = structuredClone(f.room);
  f.league.data.season_text =
    f.league.data.current_period!.season_text =
    f.members.period.season_text =
      "2029 Wk 1";
  const next = project(f);
  assert.equal(next.details.ahead, 1);
  assert.equal(next.details.roomLabel, "Week 0");
  assert.equal(next.review.week.label, "Week 1");
  assert.equal(next.summary.ready, 0);
  assert.equal(next.summary.additions, 3);
  assert.equal(next.details.advance, "");
  assert.equal(next.details.recap[0].final, "22–21");
  assert.match(next.details.drafts.recap, /Week 0 confirmed finals/);
  assert.match(next.details.drafts.recap, /22–21/);
  assert.match(next.details.drafts.reminder, /<t:\d+:R>/);
  assert.equal(next.details.games.length, 1);
  assert.match(next.details.drafts.announcement, /Week 1 is open/);
  assert.match(next.details.drafts.announcement, /California at LSU/);
  assert.doesNotMatch(next.details.drafts.reminder, /22–21|Advance window/);
  assert.deepEqual(f.room, original);
  assert.throws(f.review);
});
test("CPU games, completed games and readiness stay independent, duplicate games collapse", () => {
  const f = fixture();
  const cpu = { team: "Temple", user_id: -1, score: 13, team_key: 230 };
  const base = f.schedule.data[4];
  f.schedule.data = [
    f.schedule.data[0],
    f.schedule.data[1],
    { ...base, home: cpu },
    { ...base, home: cpu },
  ];
  f.members.data[3].ready_to_advance = false;
  const v = project(f);
  assert.equal(v.details.remaining, 2);
  assert.equal(v.details.games.length, 3);
  assert.equal(v.details.games.find((g) => g.kind === "CPU")?.cpu, "home");
  assert.ok(
    v.details.games.filter((g) => g.kind === "PvP").every((g) => !g.cpu),
  );
  const reverse = fixture();
  reverse.schedule.data = [{ ...base, away: cpu, home: base.away }];
  assert.equal(project(reverse).details.games[0]?.cpu, "away");
  assert.equal(v.details.verified, true);
  assert.equal(v.review.week.games.length, 2);
  assert.equal(v.summary.finals, 1);
  assert.equal(v.summary.waiting, 1);
  assert.match(v.details.drafts.reminder, /Waiting on California/);
  assert.doesNotMatch(v.details.drafts.reminder, /22–21/);
  assert.match(v.details.drafts.results, /22–21/);
  assert.match(v.details.drafts.reminder, /Houston at Temple/);
  assert.doesNotMatch(v.details.drafts.announcement, /Temple/);
  assert.equal(v.details.changed, 1);
  f.schedule.data[2].played = true;
  assert.equal(project(f).details.verified, false);
});
test("tracker-only games disappear, ambiguous opponents and broken scores require review", () => {
  const f = fixture();
  const tracking = f.schedule.data[2];
  f.schedule.data = [
    {
      ...tracking,
      kind: "user_vs_cpu",
      away: { team: "CPU", team_key: 300, user_id: -1, score: 0 },
    },
  ];
  assert.equal(project(f).details.unresolved, 0);
  assert.equal(project(f).details.games.length, 0);
  f.schedule.data = [tracking];
  assert.equal(project(f).details.unresolved, 1);
  assert.equal(project(f).details.verified, false);
  f.schedule.data = [
    {
      ...tracking,
      home: { ...tracking.away, team: "LSU", team_key: 101, user_id: 1 },
      played: true,
    },
  ];
  assert.equal(project(f).details.issues[0].reason, "Check score");
});
test("older snapshots, postseason, wrong labels and stale data never produce advances", () => {
  const f = fixture();
  f.room.currentWeek = 2;
  assert.throws(() => project(f), /behind/);
  f.room.currentWeek = 1;
  f.room.periodLabel = "Recruiting";
  assert.throws(() => project(f), /mapping/);
  f.room.periodLabel = null;
  f.league.data.season_text = "College Football Playoff";
  assert.throws(() => project(f), /mapping/);
  f.league.data.season_text = "2029 Wk 0";
  f.league.data.last_sync_at = "2029-09-01";
  assert.throws(() => project(f), /24 hours/);
});
test("background polling records aggregate changes once, isolating weeks and never storing identities", () => {
  const f = fixture();
  const a = recordCheck(project(f), stamp, null);
  f.members.data[0].ready_to_advance = false;
  const b = recordCheck(project(f), "2029-10-01T12:30:00Z", a);
  assert.equal(b.prior?.ready, 3);
  assert.equal(b.latest.ready, 2);
  assert.deepEqual(recordCheck(project(f), stamp, b), b);
  f.league.data.season_text =
    f.league.data.current_period!.season_text =
    f.members.period.season_text =
      "2029 Wk 1";
  const c = recordCheck(project(f), "2029-10-01T13:00:00Z", b);
  assert.equal(c.transition?.from, 1);
  assert.equal(c.prior, undefined);
  assert.deepEqual(
    recordCheck(project(f), "2029-10-01T13:30:00Z", c).transition,
    c.transition,
  );
  assert.doesNotMatch(
    JSON.stringify(c),
    /Baylor|Coach|discord|token|team|user_id/i,
  );
});

import { buildTeams } from "../lib/teamDashboard";
import { GET as teamsGet } from "../app/api/genesis/teams/route";
function teamFixture() {
  const snap = fixture();
  const original = snap.standings.data[0];
  snap.standings.data = snap.members.data.map((m) => ({
    ...original,
    name: m.team_name,
    team_key: m.team_key,
  }));
  const build = () => buildTeams(snap.room, snap, 4242, Date.parse(stamp));
  return { ...snap, build };
}
test("Team dashboards match aliases, show Week 0, orient scores, and omit private coach fields", () => {
  const { build, schedule } = teamFixture();
  schedule.data.push(schedule.data[0]);
  const data = build();
  assert.equal(data.teams.length, 5);
  const team = data.teams.find((t) => t.name === "California")!;
  assert.equal(team.games[0].opponent, "Florida State");
  assert.deepEqual(team.games[0].score, { won: false, us: 21, them: 22 });
  assert.equal(team.nextId, 4);
  const baylor = data.teams.find((t) => t.name === "Baylor")!;
  assert.equal(baylor.ready, true);
  assert.equal(baylor.nextId, 1);
  assert.equal(baylor.games[0].home, false);
  assert.equal(baylor.games.filter((g) => g.id === 1).length, 1);
  assert.equal(baylor.games[0].score, null);
  assert.doesNotMatch(
    JSON.stringify(data),
    /Member0|Coach 1|PC-SYNC|user_id|team_key/,
  );
});
test("Dashboards skip old unplayed games and invalid scores and flag stale snapshots", () => {
  const { build, schedule, league } = teamFixture();
  league.data.current_period!.season_text = "2029 Wk 1";
  league.data.last_sync_status = "failed";
  schedule.data[1].away.score = 21;
  const data = build();
  assert.equal(data.fresh, false);
  assert.equal(data.teams.find((t) => t.name === "Baylor")?.nextId, null);
  assert.equal(
    data.teams.find((t) => t.name === "California")?.games[0].score,
    null,
  );
});
test("Team match and season boundaries prevent mixing snapshots", () => {
  const { build, standings, room } = teamFixture();
  standings.data_version++;
  assert.throws(build, /incomplete/);
  standings.data_version--;
  room.seasonYear++;
  assert.throws(build, /incomplete/);
  room.seasonYear--;
  standings.data[0].name = "LSU";
  assert.throws(build, /team match/);
});
test("Team read requires the preview branch and commissioner access", async () => {
  const saved = { ...process.env };
  try {
    const r = new Request("https://example.test/api/genesis/teams");
    process.env.VERCEL_ENV = "production";
    assert.equal((await teamsGet(r)).status, 404);
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_GIT_COMMIT_REF = "preview/genesis-dynasty-sync";
    assert.equal((await teamsGet(r)).status, 401);
  } finally {
    process.env = saved;
  }
});

import { buildBook } from "../lib/bookSnapshot";
test("Sportsbook matches only Genesis PvP, handles the Week 0 offset and suppresses conflicting finals", () => {
  const f = teamFixture();
  const first = f.schedule.data[0];
  f.schedule.data = [first];
  const kickoff = "2029-10-01T18:00:00Z";
  f.room.genesisPicks = {
    matchups: [
      {
        awayTeam: "Baylor",
        homeTeam: "LSU",
        seasonYear: 2029,
        seasonWeek: 1,
        scheduledKickoffAt: kickoff,
        status: "open",
        neutral: true,
      } as import("../lib/season").GenesisPickMatchup,
    ],
  };
  const build = () => buildBook(f.room, f, 4242, Date.parse(stamp));
  const result = build();
  assert.equal(result.events[0].kickoff, Date.parse(kickoff));
  assert.equal(result.events[0].line?.venue, 0);
  assert.doesNotMatch(
    JSON.stringify(result),
    /Member0|Coach 1|user_id|threadId/,
  );
  f.schedule.data.push({ ...first, played: true });
  assert.equal(build().events[0].status, "review");
  f.schedule.data = [{ ...first, kind: "user_vs_cpu" }];
  assert.equal(build().events.length, 0);
});

import { commissionerOverview, draft } from "../lib/commissioner";
import {
  GET as controlGet,
  PUT as controlPut,
} from "../app/api/genesis/commissioner/route";
import { GET as sportsbookGet } from "../app/api/genesis/sportsbook/route";
import { GET as recruitingCron } from "../app/api/genesis/recruiting/scheduled/route";
import { getPause, validUpdate } from "../lib/previewControls";

test("Commissioner overview preserves partial data, hides coach identities, and does not mutate the room", () => {
  const f = teamFixture();
  const before = structuredClone(f.room);
  const monitor = {
    pauses: null,
    weekly: null,
    recruiting: null,
    sportsbook: null,
  };
  const view = commissionerOverview(
    f.room,
    4242,
    f,
    null,
    monitor,
    Date.parse(stamp),
  );
  assert.ok(view.weekly.data);
  assert.ok(view.sportsbook.data);
  assert.equal(view.recruiting.data, null);
  assert.equal(view.weekly.data.canReview, false);
  assert.ok(view.drafts.some((d) => d.title === "Readiness reminder"));
  assert.doesNotMatch(
    JSON.stringify(view),
    /user_id|PC-SYNC|Coach 1|Member0|discordTeamRoleIds/,
  );
  assert.deepEqual(f.room, before);
  const expired = commissionerOverview(
    f.room,
    4242,
    f,
    null,
    monitor,
    Date.parse(stamp) + 90000000,
  );
  assert.equal(expired.weekly.data, null);
  assert.equal(expired.drafts.length, 0);
  assert.notEqual(
    draft("Weekly", "Final", "21–17").id,
    draft("Weekly", "Final", "24–17").id,
  );
});
test("Commissioner switches only accept known temporary actions scoped to the current season", () => {
  const good = { season: 2029, setting: "weekly", paused: true };
  assert.ok(validUpdate(good, 2029));
  for (const x of [
    null,
    {},
    { ...good, setting: "send" },
    { ...good, season: 2030 },
    { ...good, paused: 1 },
    { ...good, advance: true },
  ])
    assert.equal(validUpdate(x, 2029), false);
});
test("Only the room owner can pause preview jobs. External calls stay read-only, and individual pauses affect only their targets", async () => {
  const original = { ...process.env },
    real = global.fetch;
  const url = "https://example.invalid/api/genesis/commissioner";
  const request = (token: string, setting: string, paused = true) =>
    new Request(url, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify({ season: 2029, setting, paused }),
    });
  const control = (setting: string, paused = true) =>
    controlPut(request("owner", setting, paused));
  const read = (token: string) =>
    new Request(url, { headers: { authorization: "Bearer " + token } });
  try {
    Object.assign(process.env, {
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "preview/genesis-dynasty-sync",
      GENESIS_ROOM_ID: "controller",
      GENESIS_LEAGUE_ID: "4242",
      DYNASTY_API_KEY: "fixture-key",
      CRON_SECRET: "fixture-cron",
      SUPABASE_SERVICE_ROLE_KEY: "fixture-server",
      NEXT_PUBLIC_SUPABASE_URL: "https://sample.invalid",
    });
    const f = teamFixture();
    f.league.data.last_sync_at = new Date().toISOString();
    for (const m of f.members.data) m.captured_at = f.league.data.last_sync_at;
    const feeds: Record<string, unknown> = {
      "/v1/league": f.league,
      "/v1/members": f.members,
      "/v1/schedule": f.schedule,
      "/v1/standings": f.standings,
    };
    const methods: string[] = [];
    global.fetch = async (input, init) => {
      const r = new Request(input, init);
      methods.push(r.method);
      const u = new URL(r.url);
      if (u.host === "sample.invalid") {
        if (u.pathname === "/auth/v1/user")
          return Response.json({
            id:
              r.headers.get("authorization") === "Bearer owner"
                ? "owner"
                : "coach",
          });
        return Response.json(
          u.searchParams.get("user_id") === "eq.coach"
            ? []
            : [{ season_data: f.room }],
        );
      }
      return u.pathname in feeds
        ? Response.json(feeds[u.pathname])
        : Response.json({}, { status: 404 });
    };
    assert.equal((await controlPut(request("", "weekly"))).status, 401);
    assert.equal((await controlPut(request("coach", "weekly"))).status, 403);
    assert.equal((await control("send")).status, 400);
    assert.equal(proxy(new NextRequest(url, { method: "POST" })).status, 403);
    assert.equal(proxy(new NextRequest(url, { method: "PUT" })).status, 200);
    const changed = await control("weekly");
    assert.equal(changed.status, 200);
    const { until } = await changed.json();
    assert.ok(until > Date.now());
    const scope = { league: 4242, id: "controller", room: f.room };
    assert.equal(await getPause(scope, "weekly", until + 1), 0);
    assert.equal(await getPause({ ...scope, id: "other" }, "weekly"), 0);
    assert.equal(await getPause(scope, "recruiting"), 0);
    const cron = () => scheduledGet(read("fixture-cron"));
    assert.equal((await (await cron()).json()).weeklyPaused, true);
    assert.equal((await control("sportsbook")).status, 200);
    assert.equal((await (await cron()).json()).weeklyPaused, true);
    assert.equal((await control("newsroom")).status, 200);
    assert.equal((await (await cron()).json()).paused, true);
    assert.equal((await control("recruiting")).status, 200);
    assert.equal(
      (await (await recruitingCron(read("fixture-cron"))).json()).paused,
      true,
    );
    assert.equal((await control("picks")).status, 200);
    assert.ok(
      (await (await sportsbookGet(read("owner"))).json()).picksPause > 0,
    );
    const body = await (await controlGet(read("owner"))).json();
    assert.ok(body.weekly.data);
    assert.equal(body.pauses.weekly, until);
    assert.deepEqual([...new Set(methods)], ["GET"]);
    for (const setting of [
      "weekly",
      "newsroom",
      "recruiting",
      "sportsbook",
      "picks",
    ])
      assert.equal((await (await control(setting, false)).json()).until, 0);
    assert.equal(
      (await (await sportsbookGet(read("owner"))).json()).picksPause,
      0,
    );
    process.env.VERCEL_ENV = "production";
    assert.equal((await control("weekly")).status, 404);
    assert.equal((await controlGet(read("owner"))).status, 404);
  } finally {
    process.env = original;
    global.fetch = real;
  }
});

import { buildNews } from "../lib/newsroom";
import { GET as newsGet } from "../app/api/genesis/newsroom/route";
function newsFixture() {
  const f = teamFixture();
  const base = f.schedule.data[0];
  const period = f.league.data.current_period!;
  for (const p of [period, f.members.period, f.standings.period])
    p.season_text = "2029 Wk 2";
  f.league.data.season_text = period.season_text;
  const side = (n: number, score: number) => ({
    team: f.members.data[n]?.team_name ?? "CPU " + n,
    team_key: n + 100,
    user_id: n >= 5 ? -1 : n,
    score,
  });
  const game = (
    key: number,
    w: number,
    a: number,
    h: number,
    x: number,
    y: number,
  ): Game => ({
    ...base,
    key,
    week: w,
    displayed_week: "Week " + w,
    played: x !== y,
    away: side(a, x),
    home: side(h, y),
    kind:
      a >= 5 && h >= 5 ? "cpu_vs_cpu" : h >= 5 ? "user_vs_cpu" : "user_vs_user",
  });
  f.schedule.data = [
    game(11, 0, 0, 1, 31, 21),
    game(12, 1, 0, 6, 0, 60),
    game(13, 1, 1, 7, 24, 14),
    game(14, 2, 0, 2, 0, 0),
    game(15, 2, 6, 7, 3, 7),
  ];
  f.schedule.data[0].home.rank_at_game = 8;
  f.standings.data[0].wins = 1;
  f.standings.data[0].losses = 1;
  f.standings.data[1].wins = 1;
  f.standings.data[1].losses = 1;
  const build = () => buildNews(f.room, f, 4242, Date.parse(stamp));
  return { f, game, build };
}
test("Rankings double PvP, cap margins, use opponents’ other games, and never count future results", () => {
  const { f, game, build } = newsFixture();
  const d = build();
  const t = d.rankings.find((r) => r.name === "Baylor")!;
  assert.equal(d.rankings.length, 5);
  assert.equal(d.games.length, 3);
  assert.equal(t.parts.record, 27);
  const shutout = d.games.find((g) => g.home.score === 60)!;
  assert.equal(shutout.away.player, true);
  assert.equal(shutout.home.player, false);
  assert.equal(t.schedule[0].opponentPlayer, false);
  assert.equal(t.schedule[1].opponentPlayer, true);
  assert.equal(t.margin, -0.3);
  assert.equal(t.sos, 50);
  assert.equal(t.schedule[0].oppLosses, 1);
  assert.equal(t.schedule[1].oppWins, 1);
  assert.equal(d.mismatches, 0);
  assert.ok(d.stories.some((s) => s.title === "Genesis power rankings"));
  f.schedule.data.push(game(16, 3, 1, 0, 50, 0));
  assert.deepEqual(build().rankings, d.rankings);
  assert.doesNotMatch(
    JSON.stringify(d),
    /Member0|discordTeamRoleIds|user_id|Coach 1|PC-SYNC/,
  );
});
test("News uses game-time ranks and switches the featured matchup from preview to final", () => {
  const { f, build } = newsFixture();
  f.standings.data[0].rank = 1;
  const before = build();
  assert.equal(before.upsets.length, 1);
  assert.equal(before.upsets[0].home.poll, 8);
  assert.equal(before.highlight?.home, "Florida State");
  assert.ok(before.stories.some((s) => s.title === "Game of the week"));
  const g = f.schedule.data[3];
  g.played = true;
  g.away.score = 20;
  g.home.score = 24;
  g.away.rank_at_game = 11;
  g.home.rank_at_game = 19;
  f.standings.data[0].losses++;
  f.standings.data[2].wins++;
  const after = build();
  assert.equal(after.upsets.length, 2);
  assert.equal(after.highlight?.score?.home, 24);
  assert.ok(!after.stories.some((s) => s.title === "Game of the week"));
  assert.ok(after.stories.some((s) => s.title.includes("Upset")));
  assert.ok(after.rankings.some((t) => !!t.change));
  const overview = commissionerOverview(
    f.room,
    4242,
    f,
    null,
    { pauses: null, weekly: null, sportsbook: null, recruiting: null },
    Date.parse(stamp),
  );
  assert.ok(
    overview.drafts.some(
      (d) => d.channel === "Newsroom" && d.title === "Week 2 recap",
    ),
  );
});
test("Conflicting finals and stale feeds do not produce misleading ranking posts", () => {
  const { f, build } = newsFixture();
  const g = f.schedule.data[1];
  f.schedule.data.push({ ...g });
  assert.equal(build().games.length, 3);
  f.schedule.data.push({ ...g, away: { ...g.away, score: 36 } });
  assert.equal(build().skipped, 1);
  const edition = build();
  assert.ok(edition.mismatches > 0);
  const row = edition.rankings.find((t) => t.mismatch)!;
  assert.notDeepEqual(row.standing, { wins: row.wins, losses: row.losses });
  assert.match(weeklyEdition(edition), /Provisional/);
  assert.doesNotMatch(weeklyEdition(edition), /#1 /);
  assert.ok(!build().stories.some((s) => s.title === "Genesis power rankings"));
  f.league.data.last_sync_status = "failed";
  assert.equal(build().stories.length, 0);
  f.schedule.data_version++;
  assert.throws(build, /incomplete/);
});
test("Newsroom only accepts authenticated preview reads", async () => {
  const env = { ...process.env };
  try {
    const url = "https://example.invalid/api/genesis/newsroom";
    process.env.VERCEL_ENV = "production";
    assert.equal((await newsGet(new Request(url))).status, 404);
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_GIT_COMMIT_REF = "preview/genesis-dynasty-sync";
    assert.equal((await newsGet(new Request(url))).status, 401);
    assert.equal(proxy(new NextRequest(url, { method: "POST" })).status, 403);
  } finally {
    process.env = env;
  }
});

import { leagueHistory } from "../lib/leagueHistory";
import { records, rivalries, conferences } from "../lib/records";
import { mergeWeeks } from "../lib/rankArchive";
import { rankingWeeks } from "../lib/newsroom";
import { GET as historyGet } from "../app/api/genesis/history/route";
import type { HistorySource } from "../lib/historySource";

function historical() {
  const { f } = newsFixture();
  const past = {
    id: "old",
    sourceChannelId: "hidden-source",
    sourceMessageId: "hidden-id",
    teamA: "Colorado",
    teamB: "LSU",
    scoreA: 24,
    scoreB: 17,
    gameType: "pvp" as const,
    playerA: "Coach 0",
    playerB: "Coach 1",
    stage: "Week 1",
    seasonYear: 2028,
  };
  f.room.genesisHistory = {
    games: [past],
    lastSyncedAt: stamp,
    messagesScanned: 1,
    sourceCounts: {},
  };
  f.standings.data[1].conference = "SEC";
  f.standings.data[0].conference = "Big 12";
  const src: HistorySource = {
    seasons: [{ year: 2029, schedule: f.schedule, standings: f.standings }],
    periods: [],
    missing: [],
    honors: [],
  };
  return {
    f,
    past,
    src,
    old: f.room.genesisHistory.games,
    go: () => leagueHistory(f.room, f, src, 4242),
  };
}
test("Career records follow coaches across schools, keep rematches and exclude duplicate or undated finals", () => {
  const { past, old, go } = historical();
  old.push(
    {
      ...past,
      teamA: "LSU",
      teamB: "Colorado",
      scoreA: 17,
      scoreB: 24,
      playerA: "Coach 1",
      playerB: "Coach 0",
    },
    { ...past, stage: "Week 8", scoreA: 10 },
    { ...past, seasonYear: undefined },
    { ...past, seasonYear: 2029 },
  );
  const h = go();
  assert.equal(h.games.length, 5);
  assert.equal(h.skipped.undated, 1);
  assert.equal(h.skipped.duplicate, 1);
  const r = records(h.games, "Coaches").find((r) => r.name === "Coach 0")!;
  assert.deepEqual(r.teams, ["Colorado", "Baylor"]);
  assert.deepEqual(
    [r.wins, r.losses, r.pvpWins, r.best, r.run],
    [2, 2, 2, 1, -1],
  );
  assert.equal(rivalries(h.games, "Coaches")[0].games.length, 3);
  assert.equal(rivalries(h.games, "Schools").length, 2);
  assert.doesNotMatch(
    JSON.stringify(h),
    /hidden-id|hidden-source|user_id|sourceMessageId/,
  );
});
test("Voids, conflicting scores and impossible same-week fixtures stay out of the books", () => {
  const { f, old, past, go } = historical();
  old.push(
    { ...past, scoreA: 31 },
    { ...past, stage: "Week 2" },
    { ...past, stage: "Week 2", teamB: "Houston" },
    { ...past, stage: "Week 3" },
  );
  f.room.genesisPicks = {
    matchups: [
      {
        seasonYear: 2028,
        seasonWeek: 4,
        awayTeam: "LSU",
        homeTeam: "Colorado",
        status: "voided",
      },
    ],
  } as SeasonData["genesisPicks"];
  const d = go();
  assert.equal(d.games.filter((g) => g.year === 2028).length, 0);
  assert.equal(d.skipped.voided, 1);
});
test("Conference table excludes unknown historical affiliations, CPU games and intra-conference games", () => {
  const { go } = historical();
  const h = go();
  const c = conferences(h.games);
  assert.equal(c.counted, 1);
  assert.equal(c.missing, 1);
  assert.equal(c.rows[0].name, "Big 12");
  assert.equal(c.rows[0].diff, 10);
  assert.equal(c.rows[1].losses, 1);
});
test("Use official title games once and never manufacture a past coach or count pre-dynasty titles", () => {
  const { src, old, past, go } = historical();
  const title = {
    season: 2028,
    kind: "national_championship",
    title: "National Championships",
    conference: "",
    team: { name: "Colorado", score: 24, team_key: 1, user: "hidden-user" },
    opponent: { name: "LSU", score: 17, team_key: 2, user: "hidden-other" },
  };
  src.honors = [title, { ...title, season: 2025 }, title];
  old.push({
    ...past,
    stage: "CFP National Championship",
    playerA: undefined,
    playerB: undefined,
  });
  const h = go();
  assert.equal(h.titles.length, 1);
  const finals = h.games.filter((g) => g.order === 20);
  assert.equal(finals.length, 1);
  assert.equal(finals[0].a.coach, null);
  assert.doesNotMatch(JSON.stringify(h), /hidden-user|hidden-other/);
});
test("Weekly archive preserves closed weeks and reconciles late finals without accepting stale snapshots", () => {
  const { f } = newsFixture();
  const weeks = rankingWeeks(f.room, f, 4242);
  assert.deepEqual(
    weeks.map((w) => w.rebuilt),
    [true, true, false],
  );
  const changed = weeks.map((w) => ({
    ...w,
    version: w.version + 1,
    rows: w.rows.map((t) => ({ ...t, wins: t.wins + 1 })),
  }));
  const latest = mergeWeeks(weeks, [...changed, { ...changed[2], week: 3 }]);
  assert.deepEqual(latest[0], weeks[0]);
  assert.deepEqual(latest[2], changed[2]);
  assert.equal(mergeWeeks(latest, weeks), latest);
  assert.equal(mergeWeeks(latest, latest), latest);
});
test("History is restricted to preview owner reads", async () => {
  const env = { ...process.env };
  const url = "https://example.invalid/api/genesis/history";
  try {
    process.env.VERCEL_ENV = "production";
    assert.equal((await historyGet(new Request(url))).status, 404);
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_GIT_COMMIT_REF = "preview/genesis-dynasty-sync";
    assert.equal((await historyGet(new Request(url))).status, 401);
    assert.equal(proxy(new NextRequest(url, { method: "POST" })).status, 403);
  } finally {
    process.env = env;
  }
});

import { careers } from "../lib/legacy";
import {
  legacyFeed,
  emptyRegister,
  editRegister,
  validRegister,
} from "../lib/legacyFeed";
import {
  GET as legacyRead,
  PUT as legacyWrite,
} from "../app/api/genesis/legacy/route";
import { readHall } from "../lib/hallStore";
function legacyFixture() {
  const h = historical();
  h.src.honors = [
    {
      kind: "national_championship",
      season: 2028,
      conference: "",
      title: "Championship",
      team: { name: "Colorado", user: "Member0", team_key: 505, score: 34 },
      opponent: { name: "Miami", team_key: 506, score: 20 },
    },
    {
      kind: "conference_championship",
      season: 2028,
      conference: "SEC",
      title: "Conference championship",
      team: { name: "CPU", team_key: 300, score: 21 },
      opponent: { name: "Arkansas", team_key: 304, score: 20 },
    },
  ];
  const feed = (s = emptyRegister()) =>
    legacyFeed(h.f.room, h.go(), h.src, h.f.members.data, s);
  return { ...h, feed };
}
test("Coach legacy matches accounts across school changes, ignores CPU trophies and scores each title once", () => {
  const { feed } = legacyFixture();
  const d = feed();
  assert.equal(d.coaches.length, 5);
  assert.equal(d.trophies.length, 1);
  assert.equal(d.trophies[0].coach, "Coach 0");
  assert.equal(d.trophies[0].basis, "Dynasty account");
  const r = careers(d)[0];
  assert.equal(r.points, 14);
  assert.equal(r.national, 1);
  assert.deepEqual(
    r.seasons.map((s) => s.year),
    [2029, 2028],
  );
  assert.equal(r.current, "Baylor");
  assert.equal(d.hall.length, 0);
  assert.doesNotMatch(
    JSON.stringify(d),
    /Member0|user_id|hidden-source|discordTeamRoleIds/,
  );
});
test("Disputed credits require manual review, can be held and reset, and leave scores intact", () => {
  const { feed, f } = legacyFixture();
  f.room.genesisHistory!.postseasonAchievements = [
    {
      id: "secret",
      sourceMessageId: "1",
      sourceChannelId: "2",
      team: "Colorado",
      seasonYear: 2028,
      type: "championship",
      player: "Coach 1",
    },
  ];
  const d = feed();
  assert.equal(d.trophies[0].coach, null);
  assert.equal(d.trophies[0].evidence.length, 2);
  const id = d.trophies[0].id;
  const s = editRegister(emptyRegister(), d, {
    revision: 0,
    season: 2029,
    action: "credit",
    id,
    coach: "Coach 1",
  })!;
  assert.equal(feed(s).trophies[0].coach, "Coach 1");
  assert.deepEqual(feed(s).games, d.games);
  const held = editRegister(s, feed(s), {
    revision: 1,
    season: 2029,
    action: "credit",
    id,
    coach: null,
  })!;
  assert.equal(feed(held).trophies[0].basis, "On hold");
  const reset = editRegister(held, feed(held), {
    revision: 2,
    season: 2029,
    action: "reset",
    id,
  })!;
  assert.deepEqual(feed(reset).trophies, d.trophies);
});
test("Nominations and induction updates are revision-checked, reversible and independent of career points", () => {
  const { feed } = legacyFixture();
  const d = feed();
  const state = emptyRegister();
  const entry = {
    name: "Coach 0",
    status: "nominee",
    classYear: 2029,
    note: "Championship run",
  };
  const change = { action: "save", revision: 0, season: 2029, entry };
  const a = editRegister(state, d, change)!;
  assert.ok(validRegister(a));
  assert.equal(state.hall.length, 0);
  assert.equal(editRegister(a, feed(a), change), null);
  const b = editRegister(a, feed(a), {
    ...change,
    revision: 1,
    entry: { ...entry, status: "inducted" },
  })!;
  assert.equal(b.hall.length, 1);
  assert.equal(b.hall[0].status, "inducted");
  assert.equal(careers(feed(b))[0].points, careers(d)[0].points);
  const c = editRegister(b, feed(b), {
    action: "remove",
    name: entry.name,
    revision: 2,
    season: 2029,
  })!;
  assert.equal(c.hall.length, 0);
  for (const invalid of [
    { classYear: 2031 },
    { name: "Unknown Coach" },
    { status: "invented" },
    { note: "x".repeat(361) },
    { points: 900 },
  ]) {
    assert.equal(
      editRegister(state, d, { ...change, entry: { ...entry, ...invalid } }),
      null,
    );
  }
  assert.equal(editRegister(state, d, { ...change, season: 2028 }), null);
  assert.equal(
    editRegister(state, d, {
      action: "credit",
      revision: 0,
      season: 2029,
      id: "bogus",
      coach: "Coach 0",
    }),
    null,
  );
});
test("Legacy APIs and Hall storage are restricted to preview and require authentication", async () => {
  const env = { ...process.env };
  const url = "https://example.invalid/api/genesis/legacy";
  try {
    process.env.VERCEL_ENV = "production";
    for (const request of [legacyRead, legacyWrite])
      assert.equal((await request(new Request(url))).status, 404);
    await assert.rejects(
      () => readHall({ id: "id", league: 4242 }),
      /not configured/,
    );
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_GIT_COMMIT_REF = "preview/genesis-dynasty-sync";
    assert.equal((await legacyRead(new Request(url))).status, 401);
    assert.equal(
      (await legacyWrite(new Request(url, { method: "PUT" }))).status,
      401,
    );
    assert.equal(proxy(new NextRequest(url, { method: "DELETE" })).status, 403);
  } finally {
    process.env = env;
  }
});

import { roomConsole } from "../lib/roomConsole";
import { blank, overlay } from "../lib/roomPreview";
import { importBoard, draftMove, handoff } from "../lib/roomDraft";
import { dueReminders } from "../lib/roomReminders";
import { GET as getRoom, PUT as putRoom } from "../app/api/genesis/room/route";

function operations() {
  const f = teamFixture();
  const original = importBoard(f.room);
  const now = Date.parse(stamp);
  const run = (p = blank(2029, 1), time = now) =>
    roomConsole(f.room, p, original, f, 4242, time);
  return { f, original, run, now };
}
test("Combined EA and RTA check-ins count once, use current signals and stay isolated", () => {
  const { f, run, now } = operations();
  const before = structuredClone(f.room);
  const start = run();
  assert.equal(start.data.ready, 3);
  assert.ok(start.data.coaches[0].ea);
  assert.equal(start.data.coaches[1].ea, false);
  assert.equal(start.data.coaches[1].ready, true);
  assert.equal(start.data.coaches[2].issue, "Extension");
  assert.equal(start.data.coaches[2].ready, false);
  const mark = start.apply({ action: "discordReady", player: 1 });
  const checked = run(mark);
  assert.equal(checked.data.ready, 3);
  assert.equal(checked.data.coaches[0].rta, true);
  assert.equal(checked.data.coaches[0].source, "Discord");
  assert.throws(() => checked.apply({ action: "ready", player: 1 }));
  assert.equal(run(mark, now + 90000000).data.ready, 2);
  assert.equal(run(undefined, now + 90000000).data.ready, 1);
  assert.deepEqual(f.room, before);
  assert.doesNotMatch(
    JSON.stringify(checked.data),
    /PC-SYNC-01|Member0|user_id|discordTeamRoleIds|example|discordUserId/,
  );
});
test("Advance closes old tickets, clears holds and marks and never drags old EA readiness into a new week", () => {
  const { run, f } = operations();
  const lines = run().apply({ action: "openAll" });
  const room = run(lines);
  assert.ok(room.data.lines.length);
  assert.throws(() => room.apply({ action: "advance" }));
  const next = room.apply({
    action: "advance",
    confirm: true,
    value: "Friday at 8 PM",
  });
  const advanced = run(next);
  assert.equal(advanced.data.stage, 2);
  assert.equal(advanced.data.ready, 0);
  assert.equal(advanced.data.coaches[2].ext, null);
  assert.equal(advanced.data.lines[0].status, "locked");
  assert.equal(advanced.data.window, "Friday at 8 PM");
  assert.equal(f.room.currentWeek, 1);
  assert.ok(advanced.data.messages.some((m) => m.name === "Week advance"));
  assert.equal(
    run(advanced.apply({ action: "ready", player: 3 })).data.ready,
    1,
  );
});
test("Original lines, Discord wagers, shared book and payout calculations use the same confirmed spread", () => {
  const { run, f, now } = operations();
  const start = run();
  const p = start.apply({
    action: "open",
    away: "Baylor",
    home: "LSU",
    line: -3.5,
  });
  const open = run(p);
  const game = open.data.lines[0].key;
  assert.equal(open.data.lines[0].display, "Baylor -3.5");
  assert.equal(
    buildBook(overlay(f.room, p), f, 4242, now).events.find(
      (e) => e.away.name === "Baylor",
    )?.line?.spread,
    -3.5,
  );
  assert.throws(() =>
    open.apply({ action: "open", away: "LSU", home: "Baylor" }),
  );
  const bet = {
    action: "pick",
    game,
    player: 1,
    side: "away" as const,
    stake: 25,
  };
  assert.throws(() => open.apply({ ...bet, stake: 99999 }));
  const wager = open.apply(bet);
  assert.equal(run(wager).data.ledger[0].available, 475);
  assert.throws(() => run(wager).apply(bet));
  const lock = run(wager).apply({
    action: "kickoff",
    game,
    value: new Date(now + 10000).toISOString(),
  });
  assert.throws(() => run(lock, now + 11000).apply({ ...bet, player: 2 }));
  const grade = run(lock).apply({
    action: "final",
    game,
    scoreA: 30,
    scoreH: 20,
  });
  assert.equal(run(grade).data.lines[0].winner, "away");
  assert.ok(run(grade).data.ledger[0].available >= 525);
  assert.equal(run(grade).data.ledger[0].settled, 1);
  assert.throws(() => run(grade).apply({ action: "void", game }));
  assert.equal(
    run(run(wager).apply({ action: "void", game })).data.ledger[0].available,
    500,
  );
  assert.equal(f.room.genesisPicks, undefined);
});
test("Season handoff preserves original draft, rejects duplicates and resets preseason", () => {
  const { f, original } = operations();
  const before = structuredClone(original);
  let b = draftMove(original, f.room, "newDraft", "60");
  b = draftMove(b, f.room, "lottery", "");
  b = draftMove(b, f.room, "pause", "");
  b = draftMove(b, f.room, "select", "Baylor");
  assert.throws(() => draftMove(b, f.room, "select", "Baylor"));
  assert.throws(() => handoff(b, 2029));
  for (const t of ["LSU", "SMU", "Houston", "Arkansas"])
    b = draftMove(b, f.room, "select", t);
  const room = handoff(b, 2029);
  assert.equal(room.players[0].team, "Baylor");
  assert.equal(room.currentWeek, 0);
  assert.equal(room.seasonYear, 2030);
  assert.deepEqual(original, before);
});
test("ET scheduled reminders generate an unsent outbox entry only once", () => {
  const { run } = operations();
  const scheduled = run().apply({ action: "schedule", value: "08:00" });
  const next = dueReminders(
    scheduled,
    scheduled.reminders!,
    run(scheduled).data.bot,
    new Date(stamp),
  )!;
  assert.equal(next.messages.length, 1);
  assert.equal(
    dueReminders(next, next.reminders!, run(next).data.bot, new Date(stamp)),
    null,
  );
});
test("Room preview rejects unauthenticated reads and writes and is disabled outside preview", async () => {
  const url = "https://example.invalid/api/genesis/room";
  const old = { ...process.env };
  try {
    for (const mode of ["production", "preview"]) {
      process.env.VERCEL_ENV = mode;
      process.env.VERCEL_GIT_COMMIT_REF = "preview/genesis-dynasty-sync";
      for (const handler of [getRoom, putRoom])
        assert.equal(
          (await handler(new Request(url))).status,
          mode === "preview" ? 401 : 404,
        );
    }
  } finally {
    process.env = old;
  }
});
test("Drafted season supports RTA, Discord and advancement while the original season stays available", () => {
  const { run } = operations();
  const initial = run();
  const staged = initial.apply({ action: "stageRoster" });
  const switched = run(staged).apply({ action: "switchSeason" });
  const p = run(switched);
  assert.equal(p.data.season, 2030);
  assert.equal(p.data.ready, 0);
  assert.equal(p.data.staging, true);
  const check = p.apply({ action: "discordReady", player: 1 });
  assert.equal(run(check).data.ready, 1);
  const back = run(check).apply({ action: "switchSeason" });
  assert.equal(run(back).data.ready, initial.data.ready);
  assert.equal(run(back).data.season, 2029);
  const again = run(back).apply({ action: "switchSeason" });
  assert.equal(run(again).data.ready, 1);
  const advanced = run(again).apply({ action: "advance", confirm: true });
  assert.equal(run(advanced).data.label, "Week 0");
  assert.equal(run(advanced).data.ready, 0);
});
test("Resolving a hold restores the eligible EA signal without inventing an RTA check-in", () => {
  const { run, now } = operations();
  const grant = run().apply({
    action: "grant",
    player: 3,
    value: new Date(now + 3600000).toISOString(),
  });
  const resolved = run(grant).apply({ action: "resolve", player: 3 });
  const c = run(resolved).data.coaches[2];
  assert.equal(c.ext, null);
  assert.equal(c.ready, true);
  assert.equal(c.rta, false);
});

import {
  identity,
  verifiedIdentity,
  assigned,
  manage,
} from "../lib/coachAccess";
import { coachView, coachChange } from "../lib/coachPortal";
import {
  GET as getCoach,
  PUT as putCoach,
} from "../app/api/genesis/coach/route";
const first = identity("test", "one", "123456789012345678");
const second = identity("test", "two", "223456789012345678");
test("Coach pairing uses verified Discord or the original season account, scoped to this league", () => {
  const user = {
    id: "other",
    identities: [
      {
        provider: "discord",
        id: first.discord!,
        user_id: "other",
        identity_id: "fixture",
      },
    ],
  };
  assert.deepEqual(verifiedIdentity("test", user), first);
  assert.deepEqual(
    verifiedIdentity("test", { id: "one" }, first.discord),
    first,
  );
  assert.throws(() => verifiedIdentity("test", user, second.discord));
  assert.throws(() =>
    verifiedIdentity("test", { ...user, is_anonymous: true }),
  );
  assert.notEqual(verifiedIdentity("different", user).code, first.code);
  assert.notEqual(verifiedIdentity("test", { id: "one" }).code, first.code);
});
test("Access is opt-in, unique, revoked on demand and invalid after season or coach changes", () => {
  const { f, run } = operations();
  const p = blank(2029, 1);
  assert.equal(assigned(f.room, p, first.code), undefined);
  const q = manage(f.room, p, 1, first.code);
  assert.equal(assigned(f.room, q, first.code)?.team, "Baylor");
  assert.throws(() => manage(f.room, q, 2, first.code));
  assert.throws(() => manage(f.room, q, 3, "invalid"));
  assert.equal(
    assigned(f.room, manage(f.room, q, 1, ""), first.code),
    undefined,
  );
  assert.equal(
    assigned({ ...f.room, seasonYear: 2030 }, q, first.code),
    undefined,
  );
  assert.deepEqual(
    run(q).apply({ action: "reset", confirm: true }).access,
    q.access,
  );
  assert.deepEqual(
    run(q).apply({ action: "advance", confirm: true }).access,
    q.access,
  );
  f.room.players[0].team = "Clemson";
  assert.equal(assigned(f.room, q, first.code), undefined);
});
test("Coaches see only their own readiness and cannot submit commissioner or other player actions", () => {
  const { f, run, now } = operations();
  const current = run(),
    p = f.room.players[0];
  const view = coachView(current, p, first.discord, false, now);
  assert.equal(view.me.ea, true);
  assert.doesNotMatch(
    JSON.stringify(view),
    /extensionRequests|requestedUntilDate|discordUserId|\.com|messages|ledger|votes|pending.*2029-10-02/,
  );
  for (const action of [
    "reset",
    "advance",
    "grant",
    "remove",
    "deny",
    "lock",
    "quote",
    "open",
    "queue",
    "discordReady",
    "newDraft",
    "switchSeason",
    "resolve",
    "final",
    "void",
    "skip",
    "schedule",
    "kickoff",
  ])
    assert.throws(() => coachChange(current, p, first, false, { action }, now));
  assert.throws(() =>
    coachChange(current, p, first, false, { action: "ready", player: 2 }, now),
  );
  const next = run(
    coachChange(current, p, first, false, { action: "ready" }, now),
  );
  assert.equal(next.data.ready, current.data.ready);
  assert.equal(next.data.coaches[0].rta, true);
  assert.throws(() =>
    coachChange(next, p, first, false, { action: "ready" }, now),
  );
  f.room.readyPlayerIdsByWeek[1] = [];
  const req = { action: "request", value: "2029-10-02", reason: "Travel" };
  assert.throws(() =>
    coachChange(
      run(),
      f.room.players[1],
      second,
      false,
      { ...req, value: "2029-09-04" },
      now,
    ),
  );
  const ext = coachChange(run(), f.room.players[1], second, false, req, now);
  assert.equal(run(ext).data.coaches[1].ext?.status, "pending");
  assert.doesNotMatch(
    JSON.stringify(coachView(run(ext), p, first.discord, false, now)),
    /Travel/,
  );
});
test("Private picks use the linked play-money balance, enforce locks and settle independently", () => {
  const { f, run, now } = operations();
  const a = f.room.players[0],
    b = f.room.players[1];
  const original = structuredClone(f.room);
  const opened = run(
    run().apply({ action: "open", away: "Baylor", home: "LSU", line: -3.5 }),
  );
  const game = opened.data.lines[0].key;
  const line = run(
    opened.apply({
      action: "kickoff",
      game,
      value: new Date(now + 3600000).toISOString(),
    }),
  );
  const pick = { action: "pick", side: "home", stake: 25, game };
  assert.throws(() => coachChange(line, a, first, true, pick, now));
  assert.throws(() =>
    coachChange(line, a, first, false, { ...pick, account: "other" }, now),
  );
  assert.throws(() =>
    coachChange(line, a, identity("test", "one"), false, pick, now),
  );
  const taken = run(coachChange(line, a, first, false, pick, now));
  assert.equal(taken.ownBook(first.discord).available, 475);
  assert.equal(taken.ownBook(second.discord).lines[0].pick, null);
  assert.equal(taken.ownBook(undefined).available, null);
  assert.throws(() => coachChange(taken, a, first, false, pick, now));
  const both = run(
    coachChange(taken, b, second, false, { ...pick, side: "away" }, now),
  );
  const done = run(
    both.apply({ action: "final", game, scoreA: 34, scoreH: 10 }),
  );
  // Baylor lost its $25 ticket and earned the existing $25 PvP win bonus.
  assert.equal(done.data.ledger.find((r) => r.name === a.name)?.bonus, 25);
  assert.equal(done.ownBook(first.discord).available, 500);
  assert.equal(done.ownBook(second.discord).available, 525);
  assert.throws(() =>
    coachChange(
      run(line.apply({ action: "lock", game })),
      a,
      first,
      false,
      pick,
      now,
    ),
  );
  assert.deepEqual(f.room, original);
});
test("Draft turns follow the new roster, respect pause and clock, and advance once", () => {
  const { f, run, now } = operations();
  const a = f.room.players[0],
    b = f.room.players[1];
  const select = { action: "select", value: "Clemson" };
  const paused = run(run().apply({ action: "newDraft", value: "60" }));
  assert.throws(() => coachChange(paused, a, first, false, select, now));
  const live = run(paused.apply({ action: "pause" }));
  assert.throws(() => coachChange(live, b, second, false, select, now));
  assert.throws(() => coachChange(live, a, first, false, select, now + 60000));
  const next = run(coachChange(live, a, first, false, select, now));
  assert.equal(next.data.board.selected[0], "Clemson");
  assert.throws(() =>
    coachChange(next, a, first, false, { ...select, value: "Georgia" }, now),
  );
  assert.throws(() => coachChange(next, b, second, false, select, now));
  assert.ok(coachView(next, b, second.discord, false, now).board.canDraft);
});
test("Coach API is disabled outside the exact preview and requires a signed-in user", async () => {
  const old = { ...process.env },
    url = "https://example.invalid/api/genesis/coach";
  try {
    for (const [env, branch, status] of [
      ["production", "main", 404],
      ["preview", "other", 404],
      ["preview", "preview/genesis-dynasty-sync", 401],
    ] as const) {
      process.env.VERCEL_ENV = env;
      process.env.VERCEL_GIT_COMMIT_REF = branch;
      for (const handle of [getCoach, putCoach])
        assert.equal((await handle(new Request(url))).status, status);
    }
    assert.equal(proxy(new NextRequest(url, { method: "POST" })).status, 403);
    assert.equal(proxy(new NextRequest(url, { method: "PUT" })).status, 200);
  } finally {
    process.env = old;
  }
});

import { gradePreview } from "../lib/previewGrading";
import { profit as marketProfit } from "../lib/sportsbook";
function bookSession() {
  const { f, run, now } = operations();
  const opened = run(
    run().apply({ action: "open", away: "Baylor", home: "LSU", line: -3.5 }),
  );
  const game = opened.data.lines[0].key;
  const kickoff = new Date(now + 60000).toISOString();
  const timed = opened.apply({ action: "kickoff", game, value: kickoff });
  const a = f.room.players[0];
  const place = (
    p: typeof timed,
    market: string,
    side = "away",
    stake = 25,
    time = now,
  ) =>
    coachChange(
      run(p, time),
      a,
      first,
      false,
      { action: "pick", market, game, side, stake },
      time,
    );
  return { f, run, now, opened, game, kickoff, timed, a, place };
}
test("One verified account holds all markets and persists private ticket prices across refreshes", () => {
  const { run, timed, game, place, now, f } = bookSession();
  const start = run(timed).data.lines[0].marketLine!;
  const one = place(timed, "moneyline");
  const two = place(one, "total", "home");
  const three = place(two, "spread");
  const saved = JSON.parse(JSON.stringify(three));
  const read = run(saved).ownBook(first.discord);
  assert.equal(read.available, 425);
  assert.equal(read.pending, 75);
  assert.equal(read.balance, 500);
  assert.equal(read.history.length, 3);
  assert.deepEqual(read.history.map((t) => t.price.market).sort(), [
    "moneyline",
    "spread",
    "total",
  ]);
  assert.equal(run(saved).data.ledger.length, 1);
  assert.equal(run(saved).ownBook(second.discord).history.length, 0);
  assert.throws(() => place(one, "moneyline", "home"), /already/);
  assert.throws(() => place(two, "spread", "home", 451), /exceeds/);
  assert.throws(() => place(one, "total", "home", 1, now + 60000));
  assert.throws(() => place(timed, "parlay"));
  assert.throws(() =>
    coachChange(
      run(timed),
      f.room.players[0],
      first,
      false,
      {
        action: "pick",
        market: "moneyline",
        game,
        side: "away",
        odds: 999,
        stake: 1,
      },
      now,
    ),
  );
  f.standings.data[0].offense = 75;
  assert.equal(
    run(saved)
      .ownBook(first.discord)
      .history.find((t) => t.price.market === "total")?.price.points,
    start.total,
  );
  const closed = run(saved).apply({
    action: "final",
    game,
    scoreA: 28,
    scoreH: 25,
  });
  const book = run(closed).ownBook(first.discord);
  assert.equal(book.pending, 0);
  assert.equal(book.net, marketProfit(25, start.awayML)); // spread loses, under wins
  assert.equal(book.activity.length, 4);
  assert.equal(book.activity[0].balance, book.balance);
  assert.equal(book.bonus, 25);
  assert.equal(book.available, 525 + book.net);
  assert.deepEqual(run(closed).ownBook(first.discord), book);
});
test("No late or unverified coach wagers. Voids return every stake and pushes release credits", () => {
  const { f, game, opened, a, now, place, timed, run } = bookSession();
  for (const market of ["moneyline", "spread", "total"]) {
    assert.throws(() =>
      coachChange(
        opened,
        a,
        first,
        false,
        { action: "pick", game, side: "away", market, stake: 1 },
        now,
      ),
    );
    assert.throws(() => place(timed, market, "home", 50, now + 86400001));
  }
  const wagers = place(
    place(place(timed, "total"), "moneyline", "home"),
    "spread",
    "home",
  );
  const voided = run(run(wagers).apply({ action: "void", game })).ownBook(
    first.discord,
  );
  assert.equal(voided.available, 500);
  assert.ok(voided.history.every((t) => t.result === "void"));
  const lock = run(timed).apply({ action: "lock", game });
  assert.throws(() => place(lock, "moneyline"));
  const tie = structuredClone(wagers);
  tie.games[0].marketPicks![0].price.points = 50;
  const graded = run(
    run(tie).apply({ action: "final", game, scoreA: 20, scoreH: 30 }),
  ).ownBook(first.discord);
  assert.equal(
    graded.history.find((t) => t.price.market === "total")?.result,
    "push",
  );
  assert.equal(
    graded.net,
    25 + marketProfit(25, run(timed).data.lines[0].marketLine!.homeML),
  );
  f.schedule.data[0].home.user_id = 444;
  assert.throws(() => place(timed, "moneyline"));
});
test("An EA final settles all markets once after rollover and ambiguous results stay pending", () => {
  const { f, run, place, timed, now } = bookSession();
  const wagers = place(
    place(place(timed, "moneyline", "home"), "total"),
    "spread",
  );
  const advanced = run(wagers).apply({ action: "advance", confirm: true });
  const match = f.schedule.data[0];
  match.played = true;
  match.away.score = 31;
  match.home.score = 28;
  const read = (state: typeof advanced) => overlay(f.room, state);
  const grade = (state: typeof advanced) =>
    gradePreview(read(state), state, buildBook(read(state), f, 4242, now), now);
  const before = structuredClone(f.room);
  const graded = grade(advanced);
  assert.equal(graded.games[0].gradedBy, "dynasty");
  assert.equal(graded.messages[0].name, "Result");
  assert.match(graded.messages[0].text, /Moneyline · Baylor/);
  assert.match(graded.messages[0].text, /Total · /);
  assert.equal(graded.messages[0].thread, "Baylor at LSU");
  assert.equal(graded.games[0].atsWinner, "home");
  assert.equal(grade(graded), graded);
  assert.equal(run(graded).ownBook(first.discord).net, -25);
  assert.equal(run(advanced).ownBook(first.discord).pending, 0);
  assert.equal(run(advanced).ownBook(first.discord).history.length, 3);
  assert.deepEqual(f.room, before);
  match.home.score = 39;
  const corrected = grade(graded);
  assert.equal(corrected.messages[0].name, "Score correction");
  assert.equal(grade(corrected), corrected);
  assert.equal(run(corrected).ownBook(first.discord).bonus, 0);
  // The home underdog pays +137. The spread loss and over win cancel.
  assert.equal(
    run(corrected).ownBook(first.discord).net,
    marketProfit(25, 137),
  );
  match.home.score = 28;
  const bad = structuredClone(match);
  bad.home.score = 12;
  f.schedule.data.push(bad);
  assert.equal(grade(advanced), advanced);
  assert.equal(run(advanced).ownBook(first.discord).pending, 75);
  f.schedule.data.pop();
  match.home.score = 31;
  assert.equal(grade(advanced), advanced);
});

import {
  gameButtons,
  kickoffInstant,
  payloads,
  weekButtons,
} from "../lib/discordCards";
import { handleInteraction } from "../lib/discordInteractions";
import { weeklyCards } from "../lib/discordOutbox";
import { POST as previewDiscord } from "../app/api/genesis/discord/route";
import { generateKeyPairSync, sign } from "node:crypto";

test("Discord uses this week's coach, rejects stale components and counts EA and bot once", () => {
  const { run, f } = operations();
  const d = run().data;
  const p = blank(d.season, d.stage);
  const ready = weekButtons(d.season, d.stage)[0][0].custom_id;
  const a = f.room.players[0];
  const click = { id: "first", type: 3, data: { custom_id: ready } };
  const checked = handleInteraction(
    run(),
    p,
    first.discord!,
    a.id,
    false,
    click,
  ).next!;
  assert.equal(checked.marks[0].via, "Discord");
  assert.equal(run(checked).data.ready, d.ready);
  assert.equal(
    handleInteraction(run(checked), checked, first.discord!, a.id, false, click)
      .next,
    undefined,
  );
  const advanced = run(checked).apply({ action: "advance", confirm: true });
  assert.throws(() =>
    run(advanced).apply({ action: "discord", control: ready, player: a.id }),
  );
  assert.equal(
    advanced.messages[0].controls![0][0].custom_id,
    weekButtons(d.season, d.stage + 1)[0][0].custom_id,
  );
  const missing = run().data.coaches[0];
  const mapped = run().apply({
    action: "role",
    player: missing.id,
    value: "123456789012345678",
  });
  assert.equal(run(mapped).data.roleCount, d.roleCount + 1);
  assert.throws(() =>
    run(mapped).apply({
      action: "role",
      player: f.room.players[1].id,
      value: "123456789012345678",
    }),
  );
});
test("Kickoff is participant-only, handles time zones and rejects a replay after rescheduling", () => {
  const { run, opened, a, f } = bookSession();
  const g = opened.data.lines[0];
  const id = gameButtons(2029, 1, g)[0][0].custom_id;
  const input = {
    action: "discord",
    control: id,
    player: a.id,
    value: "2029-10-01T18:50",
    zone: "CT",
  };
  assert.throws(() => opened.apply({ ...input, player: f.room.players[2].id }));
  const state = opened.apply(input);
  assert.equal(state.games[0].scheduledKickoffAt, "2029-10-01T23:50:00.000Z");
  assert.throws(() => run(state).apply(input));
  assert.equal(kickoffInstant("2026-11-01T01:30", "ET"), "");
  assert.equal(kickoffInstant("2026-03-08T02:30", "PT"), "");
  assert.equal(
    kickoffInstant("2026-01-01T20:30", "MT"),
    "2026-01-02T03:30:00.000Z",
  );
});
test("A modal binds the price, kickoff and verified account and honors the picks pause", () => {
  const { run, timed, a, now } = bookSession();
  const data = run(timed).data;
  const buttons = gameButtons(data.season, data.stage, data.lines[0]);
  assert.equal(buttons.length, 4);
  assert.ok(buttons.flat().every((b) => b.custom_id.length <= 100));
  const id = buttons[3][1].custom_id;
  const submit = {
    type: 5,
    id: "123",
    data: {
      custom_id: id,
      components: [{ components: [{ custom_id: "stake", value: "25" }] }],
    },
  };
  const place = (paused = false, t = now, event = submit) =>
    handleInteraction(
      run(timed, t),
      timed,
      first.discord!,
      a.id,
      paused,
      event,
    );
  assert.throws(() => place(true));
  assert.throws(() => place(false, now + 60000));
  assert.throws(() =>
    place(false, now, {
      ...submit,
      data: { ...submit.data, custom_id: id + "9" },
    }),
  );
  assert.equal(
    (place(false, now, { ...submit, type: 3 }).response as { type: number })
      .type,
    9,
  );
  const saved = place().next!;
  assert.equal(run(saved).ownBook(first.discord).available, 475);
  assert.equal(run(saved).ownBook(second.discord).available, 500);
  assert.equal(saved.messages[0].thread, "Baylor at LSU");
  assert.ok(!JSON.stringify(saved.messages).includes(first.discord!));
  const cards = payloads({
    ...saved.messages[0],
    text: "@everyone " + "a".repeat(4800),
    controls: buttons,
  });
  assert.equal(cards.length, 3);
  assert.ok(
    cards.every(
      (c) =>
        !c.content.includes("@") &&
        c.content.length <= 2000 &&
        !c.allowed_mentions.parse.length,
    ),
  );
  assert.equal(cards[0].components.length, 0);
  assert.equal(cards[2].components.length, 4);
});
test("The weekly preview queues each opening, kickoff reminder and lock once", () => {
  const { f, now, timed } = bookSession();
  const room = overlay(f.room, timed);
  const view = buildWeeklyPreview(room, f, 4242, now);
  const state = weeklyCards({ ...timed, botStage: 0 }, room, view, now);
  assert.equal(
    state.messages.filter((m) => m.name === "Week opening").length,
    1,
  );
  assert.equal(
    state.messages.filter((m) => m.name === "Kickoff reminder").length,
    1,
  );
  assert.equal(weeklyCards(state, room, view, now), state);
  const locked = weeklyCards(state, room, view, now + 60000);
  assert.equal(locked.messages[0].name, "Picks closed");
  assert.equal(weeklyCards(locked, room, view, now + 60000), locked);
});
test("The disabled test endpoint rejects production, bad signatures, stale requests and other servers", async () => {
  const old = { ...process.env };
  try {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const key = publicKey
      .export({ type: "spki", format: "der" })
      .subarray(-32)
      .toString("hex");
    const send = (type = 1, age = 0, valid = true, guild = "other") => {
      const ts = String(Math.floor(Date.now() / 1000) - age);
      const body = JSON.stringify({
        type,
        application_id: "123456789012345679",
        guild_id: guild,
        id: "123456789012345670",
        data: { name: "ping" },
        member: { user: { id: "123456789012345678" } },
      });
      const sig = sign(null, Buffer.from(ts + body), privateKey).toString(
        "hex",
      );
      return previewDiscord(
        new Request("https://example.invalid/api/genesis/discord", {
          method: "POST",
          headers: {
            "x-signature-ed25519": valid ? sig : "00".repeat(64),
            "x-signature-timestamp": ts,
          },
          body,
        }),
      );
    };
    Object.assign(process.env, {
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "preview/genesis-dynasty-sync",
      GENESIS_TEST_DISCORD_PUBLIC_KEY: key,
      GENESIS_TEST_DISCORD_APPLICATION_ID: "123456789012345679",
      GENESIS_TEST_DISCORD_GUILD_ID: "123456789012345678",
    });
    assert.equal((await send()).status, 404);
    process.env.VERCEL_ENV = "preview";
    assert.equal((await send(1, 0, false)).status, 401);
    assert.equal((await send(1, 500)).status, 401);
    assert.deepEqual(await (await send()).json(), { type: 1 });
    assert.equal((await send(3)).status, 403);
    assert.equal((await send(2)).status, 403);
    const pong = await (await send(2, 0, true, "123456789012345678")).json();
    assert.equal(pong.data.flags, 64);
    assert.match(pong.data.content, /Pong!/);
    process.env.DISCORD_APPLICATION_ID = "123456789012345679";
    assert.equal((await send()).status, 404);
    delete process.env.DISCORD_APPLICATION_ID;
    process.env.DISCORD_PUBLIC_KEY = key;
    assert.equal((await send()).status, 404);
  } finally {
    process.env = old;
  }
});

import { rehearse } from "../lib/weekRehearsal";
test("Disposable week settles three markets and rolls over without changing the source", () => {
  const { f, original, now } = operations();
  const before = JSON.stringify(f);
  const report = rehearse(f.room, original, f, 4242, now);
  assert.equal(report.tickets, 3);
  assert.equal(report.passed, true, JSON.stringify(report));
  assert.equal(JSON.stringify(f), before);
  assert.deepEqual(rehearse(f.room, original, f, 4242, now), report);
});

import { resolveIdentity } from "../lib/coachAccess";
test("OAuth-only coaches use the Discord pairing and conflicting legacy accounts fail closed", async () => {
  const user = {
    id: "coach",
    identities: [{ provider: "discord", user_id: "coach", id: first.discord }],
  } as Parameters<typeof resolveIdentity>[2];
  const admin = (conflict: boolean) => {
    let index = 0;
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({
        data: index++ && conflict ? { user_id: "other" } : null,
      }),
    };
    return { from: () => query } as unknown as Parameters<
      typeof resolveIdentity
    >[0];
  };
  assert.deepEqual(await resolveIdentity(admin(false), "test", user), first);
  await assert.rejects(resolveIdentity(admin(true), "test", user));
});

import { registerTestCommands } from "../lib/testCommands";
test("Test registration checks identity, stays guild-only and avoids repeated writes", async () => {
  const old = { ...process.env };
  const app = "1584391599729934378",
    guild = "1584385921405554800";
  const commands: object[] = [];
  let client = "different";
  const mock: typeof fetch = async (url, init) => {
    if (String(url).endsWith("/users/@me"))
      return Response.json({ id: client, bot: true });
    assert.equal(
      url,
      "https://discord.com/api/v10/applications/" +
        app +
        "/guilds/" +
        guild +
        "/commands",
    );
    if (init?.method === "POST") {
      const c = {
        ...JSON.parse(String(init.body)),
        application_id: app,
        guild_id: guild,
      };
      commands.push(c);
      return Response.json(c);
    }
    return Response.json(commands);
  };
  try {
    Object.assign(process.env, {
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "preview/genesis-dynasty-sync",
      GENESIS_TEST_DISCORD_APPLICATION_ID: app,
      GENESIS_TEST_DISCORD_GUILD_ID: guild,
      GENESIS_TEST_DISCORD_PUBLIC_KEY: "fixture",
      GENESIS_TEST_DISCORD_BOT_TOKEN: "test-only",
    });
    assert.equal(await registerTestCommands(mock), "disabled");
    process.env.VERCEL_ENV = "preview";
    assert.equal(await registerTestCommands(mock), "wrong test bot");
    client = app;
    let calls = 0;
    await assert.rejects(
      registerTestCommands(async () => {
        calls++;
        return Response.json({ retry_after: 90 }, { status: 429 });
      }),
      /429/,
    );
    assert.equal(calls, 1);
    let limited = true;
    assert.equal(
      await registerTestCommands(async (url, init) => {
        if (limited) {
          limited = false;
          return Response.json({ retry_after: 0.001 }, { status: 429 });
        }
        return mock(url, init);
      }),
      "6 guild commands verified",
    );
    for (let i = 0; i < 2; i++)
      assert.equal(
        await registerTestCommands(mock),
        "6 guild commands verified",
      );
    assert.equal(commands.length, 6);
  } finally {
    process.env = old;
  }
});

import { seasonCalendar } from "../lib/dynastyCalendar";
import { matchPrompt } from "../lib/rtaPrompt";
import { genesisRoom } from "../lib/genesisRelease";

function indexedCalendar() {
  const f = fixture();
  f.league.data.season_text =
    f.league.data.current_period!.season_text =
    f.members.period.season_text =
      "2029 Wk 4";
  f.room.currentWeek = 4;
  f.room.readyPlayerIdsByWeek[4] = [2];
  f.members.data[0].opponent = "at Cincinnati";
  const first = f.schedule.data[0];
  f.schedule.data = [
    {
      ...first,
      kind: "user_vs_cpu",
      week: 4,
      displayed_week: "Week 3",
      home: { ...first.home, team: "Cincinnati", team_key: 888, user_id: -1 },
    },
    {
      ...first,
      key: 23,
      kind: "user_vs_cpu",
      week: 5,
      displayed_week: "Week 4",
      home: { ...first.home, team: "Colorado", team_key: 999, user_id: -1 },
    },
    { ...f.schedule.data[1], week: 4, displayed_week: "Week 3" },
  ];
  return f;
}
test("API period 4 means display Week 3, retains Week 3 check-ins and excludes next week's opponent", () => {
  const f = indexedCalendar();
  const c = seasonCalendar(f.league, f.members, f.schedule);
  const view = project({ ...f, ...c });
  assert.equal(view.review.week.label, "Week 3");
  assert.equal(view.review.week.stage, 4);
  assert.equal(view.details.ahead, 0);
  assert.equal(view.summary.ready, 1);
  assert.equal(c.period(f.standings.period).season_text, "Week 3");
  assert.equal(c.label("2029 Wk 5"), "Week 4");
  assert.equal(c.label("Conference Championship"), "Conference Championship");
  assert.ok(
    view.details.games.some(
      (g) => g.away === "Baylor" && g.home === "Cincinnati",
    ),
  );
  assert.doesNotMatch(JSON.stringify(view.details.drafts), /Colorado|Week 4/);
  assert.equal(f.league.data.season_text, "2029 Wk 4");
  assert.equal(f.members.period.id, c.members.period.id);
});
test("A direct calendar remains direct. Conflicting schedule evidence and mixed data versions fail closed", () => {
  const f = indexedCalendar();
  f.schedule.data.forEach((g) => g.week--);
  assert.equal(
    seasonCalendar(f.league, f.members, f.schedule).league,
    f.league,
  );
  f.schedule.data.forEach((g) => g.week++);
  f.members.data[0].opponent = "Colorado";
  f.members.data[2].opponent = "California";
  assert.throws(
    () => seasonCalendar(f.league, f.members, f.schedule),
    /opponents/,
  );
  f.schedule.data_version++;
  assert.throws(
    () => seasonCalendar(f.league, f.members, f.schedule),
    /snapshot changed/,
  );
});
test("Week 0 is not preseason. The next actual advance uses the following game's week", () => {
  const f = indexedCalendar();
  for (const n of [1, 5]) {
    f.league.data.season_text =
      f.league.data.current_period!.season_text =
      f.members.period.season_text =
        "Week " + n;
    f.members.data[0].opponent = n === 1 ? "" : "Colorado";
    f.schedule.data.push({
      ...f.schedule.data[0],
      key: 99,
      week: 1,
      displayed_week: "Week 0",
    });
    const c = seasonCalendar(f.league, f.members, f.schedule);
    assert.equal(c.league.data.season_text, "Week " + (n - 1));
  }
});
test("Discord delivery proof requires the current season, week, app and ready button and returns no message content", () => {
  const f = indexedCalendar();
  const message = {
    id: "111111111111111111",
    timestamp: stamp,
    author: { id: "app" },
    content: "@everyone\n# Week 3 2029\n## Planned advance",
    components: [{ components: [{ custom_id: "ready:" + genesisRoom }] }],
  };
  assert.deepEqual(matchPrompt([message], "app", f.room), { postedAt: stamp });
  for (const patch of [
    { content: "# Week 4 2029" },
    { content: "# Week 3 2028" },
    { author: { id: "coach" } },
    { components: [] },
    { components: [{ components: [{ custom_id: "ready:other" }] }] },
  ])
    assert.equal(matchPrompt([{ ...message, ...patch }], "app", f.room), null);
});

import { prepareWeek, verifyApproval, type WeeklyRoom } from "../lib/weekPrep";
import { previewWeek, publishWeek } from "../lib/weekDelivery";
import { weeklyRelease } from "../lib/genesisRelease";
function opener() {
  const { f, now } = operations();
  f.schedule.data = f.schedule.data.slice(0, 2);
  f.members.data[4].opponent = "Bye";
  f.room.discordTeamRoleIds = {
    Baylor: "123456789012345678",
    LSU: "123456789012345679",
  };
  const patch = blank(2029, 1);
  patch.marks.push({
    id: 1,
    name: f.room.players[0].name,
    team: "Baylor",
    via: "Discord",
  });
  return {
    room: f.room as WeeklyRoom,
    league: 4242,
    snap: {
      league: f.league,
      schedule: f.schedule,
      members: f.members,
      standings: f.standings,
    },
    patch,
    now,
    bot: {
      endpoint: true,
      roles: new Set(Object.values(f.room.discordTeamRoleIds)),
    },
    prompt: {
      label: "Week 0 2029",
      checked: true,
      postedAt: stamp as null | string,
    },
  };
}
test("Prepare prices only missing PvPs, preserves marks and skips a check-in already on Discord", async () => {
  const input = opener();
  const before = structuredClone(input);
  const plan = prepareWeek(input);
  assert.deepEqual(plan.data.blockers, []);
  assert.equal(plan.data.move, false);
  assert.equal(plan.data.check.include, false);
  assert.equal(plan.data.games.length, 2);
  assert.equal(plan.jobs.length, 1);
  assert.ok(plan.data.games[0].line?.total);
  assert.match(plan.jobs[0].text, /Projected/);
  assert.doesNotMatch(
    JSON.stringify(plan.data),
    /123456789012345678|Member0|Coach 0|user_id/,
  );
  assert.throws(() => previewWeek(plan, input.patch, "forged"));
  const next = previewWeek(plan, input.patch, plan.data.revision);
  assert.deepEqual(input, before);
  assert.deepEqual(next.marks, input.patch.marks);
  assert.equal(next.messages.length, 1);
  assert.equal(next.games[0].displayLine, plan.data.games[0].display);
  assert.equal(prepareWeek({ ...input, patch: next }).data.changes, false);
  input.room.genesisPicks = {
    matchups: [
      {
        ...next.games[0],
        awayTeam: "LSU",
        homeTeam: "Baylor",
        status: "locked",
      },
    ],
  };
  assert.equal(prepareWeek(input).jobs.length, 0);
  await assert.rejects(
    publishWeek(plan, plan.data.revision, async () => assert.fail()),
    /disabled/,
  );
});
test("Advance follows the console stage once, requires resolved extensions and never resends a drafted prompt", () => {
  const input = opener();
  input.prompt.postedAt = null;
  input.patch.stage = input.room.currentWeek = 0;
  assert.match(prepareWeek(input).data.blockers.join(" "), /extensions/);
  input.room.extensionRequests = [];
  const plan = prepareWeek({
    ...input,
    options: { deadline: "Tuesday at 9 PM ET" },
  });
  assert.deepEqual(plan.data.blockers, []);
  assert.equal(plan.data.move, true);
  assert.match(plan.data.check.text, /Tuesday at 9 PM ET/);
  assert.doesNotMatch(plan.data.check.text, /@everyone/);
  assert.equal(plan.target.currentWeek, 1);
  assert.deepEqual(plan.target.readyPlayerIdsByWeek[0], [4]);
  assert.deepEqual(plan.target.readyPlayerIdsByWeek[1], []);
  const next = previewWeek(plan, input.patch, plan.data.revision);
  assert.equal(next.stage, 1);
  assert.equal(next.marks.length, 0);
  assert.equal(next.messages.length, 2);
  const again = prepareWeek({ ...input, patch: next });
  assert.equal(again.data.changes, false);
  assert.equal(again.data.check.canPrompt, false);
  assert.equal(input.room.currentWeek, 0);
});
test("Line edits, new check-ins, completed games or unverified bot routes invalidate approval", () => {
  const input = opener();
  const start = prepareWeek(input);
  const draft = {
    key: start.jobs[0].key,
    spread: 7.5,
    neutral: true,
    include: true,
  };
  const edited = prepareWeek({ ...input, options: { lines: [draft] } });
  assert.equal(edited.data.games[0].line?.spread, 7.5);
  assert.equal(edited.jobs[0].line.neutral, true);
  assert.throws(() => verifyApproval(edited, start.data.revision));
  assert.equal(
    prepareWeek({
      ...input,
      options: { lines: [{ ...draft, include: false }] },
    }).jobs.length,
    0,
  );
  assert.throws(() =>
    prepareWeek({ ...input, options: { lines: [{ ...draft, spread: 7.2 }] } }),
  );
  assert.ok(
    prepareWeek({ ...input, now: input.now + 3700000 }).data.blockers.length,
  );
  assert.ok(prepareWeek({ ...input, bot: null }).data.blockers.length);
  input.room.readyPlayerIdsByWeek[1].push(1);
  assert.throws(() => verifyApproval(prepareWeek(input), start.data.revision));
  input.snap.schedule.data[0].played = true;
  assert.equal(prepareWeek(input).jobs.length, 0);
  input.room.weekDeliveries = { [draft.key]: "reserved" };
  assert.match(prepareWeek(input).data.blockers.join(" "), /unconfirmed/);
});
test("Weekly route is private and disabled outside the preview and explicit release", async () => {
  const { PUT } = await import("../app/api/genesis/week/route");
  const previous = { ...process.env };
  try {
    const req = () =>
      new Request("https://sample.test/api/genesis/week", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "prepare" }),
      });
    Object.assign(process.env, {
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "preview/genesis-dynasty-sync",
      GENESIS_WEEK_PUBLISH: "enabled",
    });
    assert.equal(weeklyRelease(), false);
    assert.equal((await PUT(req())).status, 401);
    Object.assign(process.env, {
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "main",
      GENESIS_WEEK_PUBLISH: "",
    });
    assert.equal((await PUT(req())).status, 404);
  } finally {
    process.env = previous;
  }
});

import { coachWeek, memberWeek, weeklyBundle } from "../lib/memberWeek";
test("Member week shares team signals with no identities and counts overlapping sources once", () => {
  const { room, snap, league, now } = opener();
  const summary = memberWeek(room, snap, league, now)!;
  const bundle = weeklyBundle(room, snap, league, now)!;
  const player = room.players.find((p) => bundle.gameReady.includes(p.id));
  assert.ok(player);
  assert.equal(coachWeek(bundle, room, player.name).readyInGame, true);
  assert.equal(coachWeek(bundle, room, "unknown").readyInGame, false);
  assert.equal(summary.readyInGame, false);
  assert.ok(!("gameReady" in summary));
  // Florida State has an extension and a real check-in. Keep both visible.
  assert.deepEqual(summary.readyTeams, [
    "Baylor",
    "Florida State",
    "California",
  ]);
  assert.equal(summary.ready, 4);
  assert.equal(room.extensionRequests[0].status, "pending");
  assert.equal(summary.games.length, 2);
  assert.doesNotMatch(
    JSON.stringify(summary),
    /Member0|Coach 0|user_id|discord|123456789012345/,
  );
  room.readyPlayerIdsByWeek[1].push(1);
  assert.equal(memberWeek(room, snap, league, now)?.ready, 4);
  assert.equal(memberWeek(room, snap, league, now + 3700000), null);
  room.currentWeek = 0;
  assert.equal(memberWeek(room, snap, league, now), null);
});

test("Only current PvPs can be posted in lines mode without reading or changing the weekly prompt", () => {
  const input = opener();
  const review = prepareWeek({ ...input, purpose: "lines", prompt: null });
  assert.deepEqual(review.data.blockers, []);
  assert.equal(review.data.check.canPrompt, false);
  assert.equal(review.data.move, false);
  assert.equal(review.target, input.room);
  assert.equal(review.jobs.length, 1);
  const prior = structuredClone(input.patch);
  const next = previewWeek(review, input.patch, review.data.revision);
  assert.equal(next.games.length, 1);
  assert.deepEqual(
    next.messages.map((m) => m.channel),
    ["matchups"],
  );
  assert.deepEqual(input.patch, prior);
  const { games, messages, version, ...rest } = next;
  assert.deepEqual({ ...rest, games: [], messages: [], version: 0 }, prior);
  assert.equal(version, 1);
  assert.equal(games.length, messages.length);
  assert.equal(
    prepareWeek({ ...input, purpose: "lines", patch: next, prompt: null }).data
      .changes,
    false,
  );
  assert.throws(() => verifyApproval(prepareWeek(input), review.data.revision));
  assert.throws(() =>
    prepareWeek({ ...input, purpose: "lines", options: { prompt: true } }),
  );
  assert.throws(() =>
    prepareWeek({
      ...input,
      purpose: "lines",
      options: { deadline: "Tuesday" },
    }),
  );
  input.room.currentWeek = 0;
  assert.throws(() => prepareWeek({ ...input, purpose: "lines" }), /align/);
});

import { applyRatingSnapshot } from "../lib/refreshRatings";
import { ensureRtaCommand } from "../lib/rtaCommand";
import { setReadySource, withPlayerMarkedReady } from "../lib/season";

test("Discord, website and commissioner check-ins are week-scoped and reversible independently of game data", () => {
  const { room, snap, now, league } = opener();
  const web = setReadySource(room, 1, 1, "Website");
  const discord = withPlayerMarkedReady(web, 5, 1);
  const host = setReadySource(discord, 4, 1, "Commissioner");
  assert.deepEqual(host.readySourcesByWeek?.[1], {
    1: "Website",
    4: "Commissioner",
    5: "Discord",
  });
  assert.equal(memberWeek(host, snap, league, now)?.ready, 5);
  const cleared = setReadySource(host, 1, 1, null);
  assert.equal(cleared.readySourcesByWeek?.[1]?.[1], undefined);
  assert.equal(memberWeek(cleared, snap, league, now)?.ready, 5);
  assert.deepEqual(cleared.readyPlayerIdsByWeek[0], [4]);
  assert.deepEqual(room.readyPlayerIdsByWeek[1], [2]);
});

test("Automatic ratings only update matching players on a fresh aligned week", () => {
  const { room, snap, league, now } = opener();
  snap.standings.data[0].overall = 96;
  const before = structuredClone(room);
  const next = applyRatingSnapshot(room, snap, league, now);
  assert.equal(next.players[0].overallRating, 96);
  assert.deepEqual({ ...next, players: room.players }, before);
  assert.deepEqual(room, before);
  assert.equal(applyRatingSnapshot(next, snap, league, now), next);
  assert.equal(applyRatingSnapshot(room, snap, league, now + 3700000), room);
  const prior = { ...room, currentWeek: 0 };
  assert.equal(applyRatingSnapshot(prior, snap, league, now), prior);
  snap.standings.data_version++;
  assert.equal(applyRatingSnapshot(room, snap, league, now), room);
});

test("Register only the missing /rta command in the verified guild", async () => {
  const guild = "123456789012345678",
    app = "123456789012345679";
  const commands = [{ name: "stream", type: 1 }];
  const request: typeof fetch = async (url, init) => {
    assert.equal(
      url,
      "https://discord.com/api/v10/applications/" +
        app +
        "/guilds/" +
        guild +
        "/commands",
    );
    if (init?.method === "GET") return Response.json(commands);
    assert.equal(init?.method, "POST");
    const command = JSON.parse(String(init.body));
    assert.equal(command.name, "rta");
    commands.push(command);
    return Response.json(command);
  };
  await ensureRtaCommand(guild, app, "demo", request);
  await ensureRtaCommand(guild, app, "demo", request);
  assert.deepEqual(
    commands.map((c) => c.name),
    ["stream", "rta"],
  );
  await assert.rejects(
    ensureRtaCommand("1584385921405554800", app, "demo", request),
  );
});

test("The ratings timer is production-only and requires the private scheduler secret", async () => {
  const { GET } = await import("../app/api/genesis/ratings/scheduled/route");
  const result = await GET(
    new Request("https://example.invalid/api/genesis/ratings/scheduled"),
  );
  assert.equal(result.status, 404);
});

import { initial as pvpFixture } from "../components/hub/sample";
import {
  advanceWatch,
  verifiedResults,
  respondToPrompt,
  type Observation,
} from "../lib/pvpWatch";
import { streamProvider, findStream } from "../lib/pvpStream";

function gameWatch() {
  const f = opener();
  const game = {
    ...structuredClone(pvpFixture.genesisPicks!.matchups[1]),
    id: "test-game",
    threadId: "123456789012345679",
    awayTeam: "Baylor",
    homeTeam: "LSU",
    awayLine: -3.5,
    seasonYear: 2029,
    seasonWeek: 1,
    stage: "Week 0",
    createdAt: new Date(f.now - 120000).toISOString(),
    status: "open" as const,
  };
  const room = { ...f.room, genesisPicks: { matchups: [game] } };
  return { ...f, room, game };
}

test("Only new links from eligible coaches in this thread lock the game", async () => {
  const { game } = gameWatch();
  for (const url of [
    "https://youtu.be/1234567890_?si=test",
    "https://youtube.com/live/1234567890-",
    "https://www.youtube.com/watch?v=12345678901",
    "https://youtube.com/@coach/live",
  ])
    assert.equal(streamProvider("Live <" + url + ">"), "YouTube");
  for (const url of [
    "https://twitch.tv.other.com/coach",
    "https://twitch.tv/videos/123",
    "https://twitch.tv@other.com/live",
    "https://example.com/?link=https://twitch.tv/coach",
    "https://youtube.com/shorts/12345678901",
  ])
    assert.equal(streamProvider(url), null);
  const at = Date.now() - 1000;
  const id = "123456789012345680";
  const msg = {
    timestamp: new Date(at).toISOString(),
    type: 0,
    author: { id },
    channel_id: game.threadId,
    id,
    content: "Kickoff https://www.twitch.tv/coach_a?src=app",
  };
  const ignored = [
    { ...msg, author: { id, bot: true } },
    { ...msg, author: { id: game.threadId } },
    { ...msg, webhook_id: id },
    { ...msg, channel_id: id },
    { ...msg, flags: 16384 },
    { ...msg, timestamp: new Date(at - 1000).toISOString() },
  ];
  const ok = async (x: string) => x === id;
  assert.equal(await findStream(ignored, game, at, ok), null);
  assert.deepEqual(await findStream([...ignored, msg], game, at, ok), {
    provider: "Twitch",
    url: "https://www.twitch.tv/coach_a",
    at,
  });
});

test("Stream locks, Dynasty confirms one aligned final twice and settlement is idempotent", () => {
  const { room, snap, game, league, now } = gameWatch();
  const observe = () => verifiedResults(room, snap, league, now)(game);
  assert.deepEqual(observe(), { unplayed: 1 });
  const locked = advanceWatch(
    room,
    game,
    now,
    { provider: "Twitch", at: now },
    observe(),
  );
  const m = locked.genesisPicks!.matchups[0];
  assert.equal(m.status, "locked");
  assert.equal(m.watch?.notice?.kind, "Twitch");
  snap.schedule.data[0].played = true;
  const result = observe();
  assert.deepEqual(result, { key: 1, away: 24, home: 23, updated: now });
  const first = advanceWatch(locked, m, now + 1000, null, result);
  const pending = first.genesisPicks!.matchups[0];
  assert.equal(pending.status, "locked");
  assert.strictEqual(
    advanceWatch(first, pending, now + 120000, null, result),
    first,
  );
  const graded = advanceWatch(first, pending, now + 121000, null, observe());
  const done = graded.genesisPicks!.matchups[0];
  assert.equal(done.status, "settled");
  assert.equal(done.gradedBy, "dynasty");
  assert.equal(done.atsWinner, "home");
  assert.equal(done.watch?.notice?.kind, "final");
  assert.ok(
    graded.genesisHistory?.games.some((g) => g.id === done.sourceGameId),
  );
  assert.strictEqual(
    advanceWatch(graded, done, now + 240000, null, result),
    graded,
  );
  assert.throws(() => verifiedResults(room, snap, league, now + 7200000));
  for (const reason of ["Force Win", "simmed", "FORCE_WIN", "disconnect"]) {
    snap.schedule.data[0].result = reason;
    assert.equal(observe(), "review");
  }
});

test("Conflicts, withdrawn finals and a different week cannot auto-grade", () => {
  const { room, game, now } = gameWatch();
  const final = { key: 1, away: 21, home: 23, updated: now };
  const first = advanceWatch(room, game, now, null, final);
  const pending = first.genesisPicks!.matchups[0];
  for (const result of [
    { ...final, away: 22 },
    { unplayed: 1 },
    { ...final, key: 2 },
    "review",
  ] as Observation[]) {
    const conflict = advanceWatch(first, pending, now + 120000, null, result);
    const m = conflict.genesisPicks!.matchups[0];
    assert.ok(m.watch?.review);
    assert.equal(
      advanceWatch(conflict, m, now + 300000, null, final).genesisPicks!
        .matchups[0].status,
      "locked",
    );
  }
  const old = advanceWatch(room, game, now, null, {
    ...final,
    updated: now - 10000,
  });
  assert.ok(old.genesisPicks!.matchups[0].watch?.review);
  for (const m of [
    { ...game, seasonWeek: 2 },
    { ...game, status: "voided" as const },
    { ...game, status: "settled" as const },
  ])
    assert.strictEqual(advanceWatch(room, m, now, null, final), room);
});

test("One hour prompt, snooze, delay and resume preserve closed lines and reject old controls", () => {
  const { room, game, now } = gameWatch();
  const locked = advanceWatch(room, game, now, {
    provider: "YouTube",
    at: now,
  });
  const m = locked.genesisPicks!.matchups[0];
  delete m.watch!.notice;
  assert.strictEqual(advanceWatch(locked, m, now + 3599999, null), locked);
  const ask = advanceWatch(locked, m, now + 3600000, null);
  const prompt = ask.genesisPicks!.matchups[0];
  assert.equal(prompt.watch?.notice?.kind, "ask");
  const token = String(now + 3600000);
  const wait = respondToPrompt(ask, prompt, "wait", token, now + 3600000)!;
  const waiting = wait.genesisPicks!.matchups[0];
  assert.equal(
    respondToPrompt(wait, waiting, "wait", token, now + 3600000),
    null,
  );
  assert.strictEqual(advanceWatch(wait, waiting, now + 5399999, null), wait);
  assert.equal(
    advanceWatch(wait, waiting, now + 5400000, null).genesisPicks!.matchups[0]
      .watch?.notice?.kind,
    "ask",
  );
  const delay = respondToPrompt(ask, prompt, "delay", token, now + 3600000)!;
  const paused = delay.genesisPicks!.matchups[0];
  assert.strictEqual(
    advanceWatch(delay, paused, now + 7200000, null, {
      key: 1,
      away: 28,
      home: 21,
      updated: now + 7200000,
    }),
    delay,
  );
  const resumed = respondToPrompt(
    delay,
    paused,
    "resume",
    token,
    now + 7200000,
  )!.genesisPicks!.matchups[0];
  assert.equal(resumed.status, "locked");
  assert.equal(resumed.watch?.nextAsk, now + 10800000);
});

import { GET as statRead } from "../app/api/genesis/stats/route";
import { GET as recruitRead } from "../app/api/genesis/recruiting/route";
import { leaders } from "../lib/leagueStats";
import type { Center } from "../lib/recruiting";
import { weeklyEdition } from "../lib/weeklyEdition";

test("Separate weekly preview includes verified headlines and binds their text to approval", () => {
  const f = opener();
  const base = {
    ...f,
    patch: undefined,
    prompt: { ...f.prompt, postedAt: null },
    options: { prompt: true, deadline:"After the Baylor game" },
  };
  const c = {
    season: 2029,
    version: 9,
    week: "Week 0",
    boardWeek: "Week 0",
    classWeek: "Week 0",
    fresh: true,
    battles: 3,
    news: [
      { stars: 5, period: "Week 0", headline: "Test Player commits to Baylor" },
    ],
    ranks: [],
  } as unknown as Center;
  const a = prepareWeek({ ...base, recruiting: c });
  assert.equal(a.message.content, a.data.check.text);
  assert.doesNotMatch(a.data.check.text,/commits to Baylor|newsroom/);
  assert.match(a.data.check.posts.join(" "), /commits to Baylor/);
  assert.match(a.data.check.posts.join(" "), /newsroom/);
  assert.doesNotMatch(a.data.check.text, /@everyone/);
  const b = prepareWeek({ ...base, recruiting: { ...c, version: 8 } });
  assert.doesNotMatch(b.data.check.posts.join(" "), /commits to Baylor/);
  assert.throws(() => verifyApproval(b, a.data.revision));
  assert.equal(
    prepareWeek({ ...base, recruiting: c, options: { prompt: false } }).data
      .check.include,
    false,
  );
  const d = buildNews(f.room, f.snap, f.league, f.now);
  assert.match(
    weeklyEdition(
      { ...d, mismatches: 0, issues: { ...d.issues, involvedGenesis: 0 } },
      c,
    ),
    /Power rankings/,
  );
  assert.equal(weeklyEdition({ ...d, fresh: false }, c), "");
});

test("Member reports authorize before cache, select the correct school and keep preview writes closed", async (t) => {
  const old = { ...process.env };
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    GENESIS_RELEASE_MODE: "members",
    GENESIS_ROOM_ID: genesisRoom,
    GENESIS_LEAGUE_ID: "4242",
    DYNASTY_API_KEY: "fixture-key",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin",
    NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-anon",
    DISCORD_CHANNEL_ID: "fixture",
    DISCORD_BOT_TOKEN: "fixture",
    DISCORD_APPLICATION_ID: "fixture",
    DISCORD_PUBLIC_KEY: "fixture",
    CRON_SECRET: "fixture",
  });
  t.after(() => {
    process.env = old;
  });
  const { room, snap } = opener();
  snap.league.data.last_sync_at = new Date().toISOString();
  const period = snap.members.period,
    base = { league_id: 4242, data_version: 9, period, season: 2029 };
  const feeds: Record<string, unknown> = {
    league: snap.league,
    members: snap.members,
    schedule: snap.schedule,
    standings: snap.standings,
    "team-stats": {
      ...base,
      data: ["Baylor", "LSU", "Georgia"].map((name, i) => ({
        name,
        team_key: i + 100,
        games_played: 3,
        stats: { OffPointsPerGame: 35 - i, DefPointsPerGame: 17 - i },
        nil_spend: "hidden-nil",
      })),
    },
    "player-stats": {
      ...base,
      data: [
        {
          team_key: 100,
          name: "Baylor QB",
          position: "QB",
          stats: { passYards: 823, passTD: 9, secret: 1 },
        },
        { team_key: 102, name: "Georgia QB", stats: { passYards: 903 } },
      ],
    },
    "awards/heisman": {
      ...base,
      data: [
        {
          team_name: "Baylor",
          position: "QB",
          name: "Baylor QB",
          rank: 1,
          stat_line: "9 TDs",
        },
      ],
    },
    recruits: {
      ...base,
      data: [
        {
          name: "A. Player",
          prospect_key: 12,
          school: { name: "LSU" },
          position: "QB",
          committed: true,
          stars: 4,
          national_rank: 25,
          top_schools: [],
          dev_trait: "hidden-trait",
        },
      ],
    },
    "recruits/commits": {
      ...base,
      data: [
        {
          name: "A. Player",
          position: "QB",
          kind: "commit",
          stars: 4,
          prospect_key: 12,
          school: { name: "LSU" },
          season_text: "2029 Wk 0",
          period_id: 19,
        },
      ],
    },
    "recruits/classes": {
      ...base,
      data: [
        {
          name: "LSU",
          rank: 7,
          points: 342,
          commits: { total: 1, five_star: 0, four_star: 1 },
        },
      ],
    },
    rosters: {
      ...base,
      data: [
        {
          player_key: 91,
          team_key: 101,
          position: "QB",
          name: "A. Player",
          class_year: "FR",
          overall: 87,
          skill_points: "hidden-trait",
          dev_trait: "hidden-trait",
          jersey: 12,
          archetype: "Scrambler",
        },
      ],
    },
    "rosters/skills": {
      ...base,
      data: [
        {
          player_key: 91,
          team_key: 101,
          history: [
            { overall: 85, season_text: "Week 0" },
            { overall: 87, season_text: "Week 1" },
          ],
        },
      ],
    },
    careers: { ...base, data: [] },
    "grades/school": { ...base, data: [] },
    history: { ...base, data: [] },
    periods: { ...base, data: [period] },
  };
  let person = "Coach 1",
    reads = 0;
  const calls: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init),
        u = new URL(req.url);
      calls.push(req.method);
      if (u.host === "fixture.invalid") {
        if (u.pathname === "/auth/v1/user")
          return Response.json({ id: "member" });
        if (u.pathname === "/rest/v1/seasons")
          return Response.json([
            { id: genesisRoom, season_data: room, user_id: "owner" },
          ]);
        if (u.pathname === "/rest/v1/season_participants")
          return Response.json(
            person ? [{ user_id: "member", player_name: person }] : [],
          );
      }
      reads++;
      const feed = feeds[u.pathname.replace(/^\/v1\//, "")];
      return feed ? Response.json(feed) : Response.json({}, { status: 404 });
    },
  );
  const request = () =>
    new Request("https://test.invalid/", {
      headers: { authorization: "Bearer member" },
    });
  const routes = {
    teams: teamsGet,
    history: historyGet,
    stats: statRead,
    gameday: dayRead,
    programs: programsRead,
    coaches: coachesRead,
    sportscenter: issueRead,
    awards: awardsRead,
    legacy: legacyRead,
    newsroom: newsGet,
    recruiting: recruitRead,
  };
  for (const [k, get] of Object.entries(routes)) {
    assert.equal((await get(new Request("https://test.invalid/"))).status, 401);
    const response = await get(request());
    assert.match(response.headers.get("cache-control") || "", /private/);
    const data = await response.json();
    assert.equal(response.status, 200, k + JSON.stringify(data).slice(0, 110));
    assert.doesNotMatch(
      JSON.stringify(data),
      /hidden-nil|hidden-trait|secret|fixture-key|discordTeamRoleIds|extensionRequests|Member0|user_id/,
    );
    if (k === "programs") {
      assert.equal(data.myTeam, "LSU");
      assert.equal(
        data.schools.find((s: { name: string }) => s.name === "LSU").players[0]
          .gain,
        2,
      );
    }
    if (k === "coaches") assert.ok(data.length >= 5);
    if (k === "gameday")
      assert.ok(data.scouts.some((s: { name: string }) => s.name === "LSU"));
    if (k === "sportscenter") assert.equal(data.recruiting.moves.length, 1);
    if (k === "teams") assert.equal(data.myTeam, "LSU");
    if (k === "newsroom") assert.equal(data.rankings.length, 5);
    if (k === "legacy") assert.equal(data.revision, null);
    if (k === "stats") {
      assert.equal(data.heisman.length, 1);
      assert.equal(data.players.length, 1);
      assert.equal(leaders(data.teams, "DefPointsPerGame")[0].name, "LSU");
      assert.equal(leaders(data.players, "passYards", "LSU").length, 0);
    }
    if (k === "recruiting") assert.equal(data.news.length, 1);
  }
  person = "Coach 0";
  assert.equal((await (await teamsGet(request())).json()).myTeam, "Baylor");
  const before = reads;
  person = "";
  for (const get of Object.values(routes))
    assert.equal((await get(request())).status, 403);
  assert.equal(reads, before);
  assert.equal((await legacyWrite(request())).status, 404);
  assert.ok(calls.every((m) => m === "GET"));
});

import { GET as awardsRead } from "../app/api/genesis/awards/route";
import { readWeeklyAwards, recruitingLeader } from "../lib/weeklyAwards";
import { gameLeaders, topPlayers } from "../lib/playerAwards";

function awardsFixture() {
  const { f, game, build } = newsFixture();
  f.schedule.data = [
    game(1, 1, 0, 1, 35, 31),
    game(2, 1, 2, 6, 21, 13),
    { ...game(3, 1, 7, 3, 10, 24), kind: "user_vs_cpu" },
    game(4, 1, 8, 9, 31, 3),
  ].map((g) => ({ ...g, has_box_score: true }));
  f.schedule.data[0].home.rank_at_game = 2;
  const calls: number[] = [];
  const response = (g: Game) => ({
    league_id: 4242,
    data_version: f.league.data_version,
    season: g.season,
    data: {
      ...g,
      box_score: {
        Success: true,
        Home: { Name: g.home.team, Score: g.home.score, Abbrev: "H" },
        Away: { Name: g.away.team, Score: g.away.score, Abbrev: "A" },
        Players: [
          {
            Name: "Runner " + g.key,
            TeamAbbrev: "H",
            Position: "RB",
            Stats: { rushYards: g.home.user_id === -1 ? 900 : 150, rushTD: 2 },
          },
          {
            Name: "Passer " + g.key,
            TeamAbbrev: "A",
            Position: "QB",
            Stats: {
              passYards: g.away.user_id === -1 ? 1500 : 300,
              passTD: g.key === 2 ? 5 : 3,
              passINT: 1,
            },
          },
          {
            Name: "DL " + g.key,
            TeamAbbrev: "H",
            Position: "DE",
            Stats: {
              defenseTotalTackles: 7,
              defenseSacks: g.home.user_id === -1 ? 12 : 1.5,
              defenseTacklesForLoss: 2,
            },
          },
          {
            Name: "DB " + g.key,
            TeamAbbrev: "A",
            Position: "CB",
            Stats: {
              defenseTotalTackles: 3,
              defenseInterceptions: g.away.user_id === -1 ? 10 : 1,
            },
          },
        ],
      },
    },
  });
  const source = {
    api: {
      getGame: async (id: number) => {
        calls.push(id);
        return response(f.schedule.data.find((g) => g.key === id)!);
      },
    },
  } as unknown as Parameters<typeof readWeeklyAwards>[0];
  const read = (week = 1) =>
    readWeeklyAwards(
      source,
      f,
      f.room,
      4242,
      null,
      week,
      undefined,
      Date.parse(stamp),
    );
  return { f, read, build, calls, response };
}
test("Separate PvP and CPU awards count only the human sides, accept home or away and score half sacks", async () => {
  const { read, calls, build, f } = awardsFixture();
  const a = await read();
  assert.deepEqual(calls, [1, 2, 3]);
  assert.equal(a.pvp.offense[0].name, "Runner 1");
  assert.equal(a.pvp.offense[0].points, 27);
  assert.deepEqual(a.pvp.offense[0].figures, { rushYards: 150, rushTD: 2 });
  assert.equal(a.pvp.defense[0].points, 13.5);
  assert.equal(a.cpu.offense[0].name, "Passer 2");
  assert.equal(a.cpu.defense[0].name, "DL 3");
  assert.equal(a.cpu.defense[0].school, "California");
  assert.equal(
    a.extras.find((e) => e.title === "Biggest upset")?.name,
    "Baylor",
  );
  assert.equal(
    topPlayers([...a.pvp.offense, { ...a.pvp.offense[0], name: "Shared" }])
      .length,
    2,
  );
  const edition = weeklyEdition(build(), null, a);
  assert.match(edition, /PvP O · Runner 1/);
  assert.match(edition, /vs CPU D · DL 3/);
  assert.doesNotMatch(edition, /Runner 2|Passer 3/);
  assert.doesNotMatch(
    weeklyEdition(build(), null, { ...a, week: 0 }),
    /Runner 1/,
  );
  f.schedule.data[0].has_box_score = false;
  const missing = await read();
  assert.equal(missing.pvp.covered, 0);
  assert.doesNotMatch(weeklyEdition(build(), null, missing), /PvP O/);
  assert.equal((await read(2)).pvp.offense.length, 0);
  await assert.rejects(read(3), /Choose a week/);
});
test("Box scores from another sync, the wrong side or unverified games cannot supply awards", async () => {
  const { f, response, read, build } = awardsFixture();
  const g = f.schedule.data[0],
    res = response(g);
  const eligible = new Map([
    [100, "Baylor"],
    [101, "LSU"],
  ]);
  const check = () =>
    gameLeaders(g, res, 4242, f.league.data_version, eligible);
  assert.ok(check());
  res.data.box_score.Home.Score++;
  assert.equal(check(), null);
  res.data.box_score.Home.Score--;
  res.data_version++;
  assert.equal(check(), null);
  g.home.user_id = 999;
  const a = await read();
  assert.equal(a.pvp.review, 1);
  assert.doesNotMatch(weeklyEdition(build(), null, a), /Runner 1/);
});
test("Recruiter honors follow the destination and count new arrivals once per week", () => {
  const e = {
    period: "Week 1",
    prospect: 1,
    stars: 4,
    destination: "Baylor",
    headline: "P. Player commits to Baylor",
    schools: ["Baylor"],
  };
  const c = {
    news: [
      e,
      e,
      { ...e, prospect: 2, stars: 5, destination: "LSU" },
      { ...e, destination: "Baylor", period: "Week 0", prospect: 8 },
    ],
    season: 2029,
  } as unknown as Center;
  assert.equal(recruitingLeader(c, 1)?.name, "LSU");
  assert.equal(recruitingLeader(c, 2), null);
});
test("Rivalries keep cross-school coaching streaks separate from school series", () => {
  const { old, past, go } = historical();
  old.push(
    { ...past, stage: "Week 3", scoreA: 33 },
    {
      ...past,
      stage: "Week 2",
      teamA: "LSU",
      teamB: "Colorado",
      playerA: "Coach 1",
      playerB: "Coach 0",
      scoreA: 24,
      scoreB: 31,
    },
  );
  const games = go().games.reverse();
  const schools = rivalries(games, "Schools")[0],
    coach = rivalries(games, "Coaches")[0];
  assert.equal(schools.streak, 3);
  assert.equal(schools.biggest?.margin, 16);
  const awarded = rivalries(games.map((g) => ({...g, awarded:true})), "Schools")[0];
  assert.equal(awarded.biggest, null);
  assert.equal(awarded.margin, null);
  assert.equal(awarded.wins, schools.wins);
  assert.equal(schools.last.winner, "Colorado");
  assert.equal(coach.games.length, 4);
  assert.equal(coach.last.stage, "2029 · Week 0");
});
test("Intentional voids do not hold awards or mask other standings differences", async () => {
  const { read, build, f, calls } = awardsFixture();
  f.room.genesisPicks = {
    matchups: [
      {
        seasonYear: 2029,
        seasonWeek: 2,
        awayTeam: "Baylor",
        homeTeam: "LSU",
        status: "voided",
        voidReason: "force_win",
      },
    ],
  } as SeasonData["genesisPicks"];
  const baylor = f.standings.data[0],
    lsu = f.standings.data[1];
  baylor.wins = 1;
  baylor.losses = 0;
  lsu.wins = 0;
  lsu.losses = 1;
  const n = build();
  assert.equal(n.rankings.filter((t) => t.voidAdjusted).length, 2);
  assert.equal(n.games.filter((g) => g.pvp).length, 0);
  const data = await read();
  assert.equal(data.pvp.voided, 1);
  assert.equal(data.pvp.review, 0);
  assert.deepEqual(calls, [2, 3]);
  assert.equal(data.pvp.offense.length, 0);
  baylor.wins++;
  assert.equal(build().rankings.filter((t) => t.voidAdjusted).length, 0);
  assert.ok(build().rankings.find((t) => t.name === "Baylor")?.mismatch);
});
test("Bad beat needs a matching settled line, excludes pushes and orients reversed matchups", async () => {
  const { read, f } = awardsFixture();
  f.room.genesisPicks = {
    matchups: [
      {
        seasonYear: 2029,
        seasonWeek: 2,
        awayTeam: "LSU",
        homeTeam: "Baylor",
        finalHomeScore: 35,
        finalAwayScore: 31,
        awayLine: 3.5,
        status: "settled",
      },
    ],
  } as SeasonData["genesisPicks"];
  const row = f.room.genesisPicks!.matchups[0];
  const beat = async () =>
    (await read()).extras.find((e) => e.title === "Bad beat");
  assert.equal((await beat())?.name, "LSU +3.5");
  row.awayLine = 4;
  assert.equal(await beat(), undefined);
  row.awayLine = 4.5;
  assert.equal((await beat())?.name, "Baylor -4.5");
  row.status = "open";
  assert.equal(await beat(), undefined);
});
import { GET as dayRead } from "../app/api/genesis/gameday/route";
import { GET as coachesRead } from "../app/api/genesis/coaches/route";
import { GET as issueRead } from "../app/api/genesis/sportscenter/route";
import { GET as programsRead } from "../app/api/genesis/programs/route";
import { recap, preview as scoutPreview } from "../lib/gameDay";
test("Previews preserve the published quote, recaps validate totals and never use another game", () => {
  const { f, response } = awardsFixture();
  const g = f.schedule.data[0],
    res = response(g),
    names = new Map([
      [100, "Baylor"],
      [101, "LSU"],
    ]);
  const p = scoutPreview(
    buildTeams(f.room, f, 4242, Date.parse(stamp)),
    null,
    "Baylor",
    "LSU",
    -7,
    53,
  )!;
  assert.ok(p.prediction.awayChance > 50);
  Object.assign(res.data.box_score.Away, { Quarters: [0, 7, 14, 14, 0] });
  Object.assign(res.data.box_score.Home, { Quarters: [10, 14, 7, 0, 0] });
  const result = recap(
    g,
    res,
    4242,
    f.league.data_version,
    names,
    p.prediction,
  )!;
  assert.match(result.forecast, /winner correct/);
  assert.match(result.headline, /17-point halftime/);
  assert.match(result.text, /Runner 1/);
  assert.match(result.periods, /Q4 14–0/);
  Object.assign(res.data.box_score.Home, { Quarters: [0, 0, 3, 7] });
  assert.equal(recap(g, res, 4242, f.league.data_version, names)?.periods, "");
  res.data.key++;
  assert.equal(recap(g, res, 4242, f.league.data_version, names), null);
});

import { sportsCenterCard } from "../lib/sportsCenterCard";
test("SportsCenter uses the prior display week, verified awards and that week's recruiting only", async () => {
  const { read, build } = awardsFixture();
  const news = build(),
    awards = await read();
  const center = {
    fresh: true,
    season: news.season,
    version: news.version,
    news: [
      {
        destination: "Baylor",
        period: "Week 1",
        headline: "Four Star commits to Baylor",
        stars: 4,
        position: "HB",
      },
      {
        destination: "Baylor",
        period: "Week 2",
        headline: "Following week",
        stars: 5,
        position: "QB",
      },
    ],
  } as Center;
  const card = sportsCenterCard(news, awards, center)!;
  assert.ok(card);
  assert.equal(card.url, "https://genesiscfb.vercel.app/sportscenter?week=1");
  assert.match(card.description, /Baylor knocked off No. 2 LSU/);
  const text = JSON.stringify(card);
  for (const detail of ["35–31", "Runner 1", "Passer 2", "Four Star"])
    assert.ok(text.includes(detail), detail);
  assert.doesNotMatch(
    text,
    /Following week|Member0|discordUser|Coach 1|user_id|@everyone|<@/,
  );
  assert.equal(sportsCenterCard(news, awards, center, news.week), null);
  assert.equal(sportsCenterCard({ ...news, week: 0 }), null);
  assert.equal(sportsCenterCard({ ...news, fresh: false }), null);
  assert.equal(sportsCenterCard({ ...news, games: [] }), null);
  const partial = sportsCenterCard(
    news,
    { ...awards, pvp: { ...awards.pvp, review: 1 } },
    center,
  )!;
  assert.doesNotMatch(JSON.stringify(partial), /Runner 1/);
  assert.match(JSON.stringify(partial), /Passer 2/);
  const stale = sportsCenterCard(
    news,
    { ...awards, version: 77 },
    { ...center, version: 77 },
  )!;
  assert.doesNotMatch(JSON.stringify(stale), /Four Star|Passer 2/);
});
function weekOneOpener() {
  const f = opener();
  const { snap, room } = f;
  room.extensionRequests = [];
  const period = snap.league.data.current_period!;
  for (const x of [period, snap.members.period, snap.standings.period])
    x.season_text = "2029 Wk 1";
  snap.league.data.season_text = period.season_text;
  const game = snap.schedule.data[0];
  snap.schedule.data = [
    snap.schedule.data[1],
    { ...game, key: 11, week: 1, displayed_week: "Week 1" },
  ];
  for (const i of [2, 3, 4]) snap.members.data[i].opponent = "Bye";
  return {
    ...f,
    patch: undefined,
    prompt: { label: "Week 1 2029", checked: true, postedAt: null },
  };
}
test("The RTA prompt stays separate from the reviewed SportsCenter text", () => {
  const f = {...weekOneOpener(), options:{deadline:"After the last game"}};
  const p = prepareWeek(f);
  assert.deepEqual(p.data.blockers, []);
  assert.ok(p.data.move);
  assert.ok(p.data.check.withRecap);
  assert.deepEqual(p.message.embeds, []);
  assert.match(p.data.check.posts[0],/^# Week 1 preview/);
  assert.match(p.data.check.posts[1],/^# Genesis SportsCenter • Week 0 recap/);
  assert.match(p.message.content!,/After the last game/);
  assert.doesNotMatch(p.message.content!, /SportsCenter|newsroom|Not set/);
  assert.equal(prepareWeek({...f,options:{...f.options,coverage:false}}).data.check.posts.length,0);
  assert.ok(p.message.components?.length);
  assert.deepEqual(p.message.allowed_mentions.parse, []);
  assert.match(p.data.check.recap!.title, /Week 0 recap/);
  assert.match(p.message.content!, /Week 1/);
  assert.ok(!p.message.content!.includes("Week 0 recap"));
  assert.equal(
    prepareWeek({ ...f, options: { prompt: false } }).message.embeds.length,
    0,
  );
  const optedOut = prepareWeek({ ...f, options: { ...f.options, recap: false } });
  assert.equal(optedOut.data.check.posts.length,1);
  assert.equal(optedOut.message.embeds.length, 0);
  assert.ok(optedOut.data.check.include);
  assert.throws(() => verifyApproval(optedOut, p.data.revision));
  assert.equal(
    prepareWeek({ ...f, prompt: { ...f.prompt, postedAt: stamp } }).message
      .embeds.length,
    0,
  );
  assert.equal(
    prepareWeek({ ...f, room: p.target, purpose: "lines", options:{} }).message.embeds
      .length,
    0,
  );
  assert.equal(
    prepareWeek({ ...f, room: p.target, options: { prompt: true } }).message
      .embeds.length,
    0,
  );
  for (const state of ["reserved", "posted"] as const) {
    const next = prepareWeek({
      ...f,
      room: { ...p.target, weekDeliveries: { [p.checkKey]: state } },
      options: { prompt: true },
    });
    assert.equal(next.message.embeds.length, 0);
    assert.equal(next.data.check.include, false);
    assert.throws(() => verifyApproval(next, p.data.revision));
  }
  f.snap.schedule.data[0].away.score = 56;
  const updated = prepareWeek(f);
  assert.notDeepEqual(p.data.check.recap, updated.data.check.recap);
  assert.throws(() => verifyApproval(updated, p.data.revision));
});

import { cpuAt, cpuMatch, setCpu } from "../lib/autopilot";
import { wagerClosed } from "../lib/weeklyWager";
import { saveGenesisPick } from "../lib/pickLedger";
import { schedule as playerSchedule } from "../lib/playerWeek";

test("CPU* reclassifies the schedule and excludes both line generation and pick paths", () => {
  const f = teamFixture();
  const game = f.schedule.data[0];
  f.schedule.data = [game, f.schedule.data[1]];
  assert.ok(buildBook(f.room, f, 4242, Date.parse(stamp)).events.length);
  f.room = setCpu(f.room, "LSU", true);
  const d = project(f);
  const matchup = d.details.games.find(g => g.away === "Baylor");
  assert.equal(matchup?.kind, "CPU");
  assert.equal(matchup?.cpu, "home");
  assert.ok(matchup?.override);
  assert.equal(d.review.queue.length, 0);
  assert.ok(!buildBook(f.room, f, 4242, Date.parse(stamp)).events.some(e => e.home.name === "LSU"));
  const m = { seasonYear: 2029, seasonWeek: 1, id: "123", awayTeam: "Baylor", homeTeam: "LSU", status: "open", picks: {} } as import("../lib/season").GenesisPickMatchup;
  f.room.genesisPicks = { matchups: [m] };
  assert.ok(wagerClosed(f.room, m));
  assert.equal(saveGenesisPick(f.room, m.id, {} as import("../lib/season").GenesisPick).ok, false);
  const rows = playerSchedule(f.room, d.details.games);
  assert.equal(rows.find(g => g.away === "Baylor")?.pvp, false);
  assert.ok(!rows.some(g => g.match));
  assert.ok(!buildWeekSummary(f.room, 1).ready.some(p => p.team === "LSU"));
  game.kind = "user_vs_cpu";
  game.home.user_id = -1;
  assert.equal(project(f).details.games.find(g => g.home === "LSU")?.cpu, "home");
  const restored = setCpu(f.room, "LSU", false);
  assert.equal(cpuMatch(restored, m), false);
});

test("Season CPU toggle is idempotent, keeps prior weeks, expires and respects manual restore", () => {
  const f = fixture();
  f.room.currentWeek = 4;
  const m = { seasonYear: 2029, seasonWeek: 4, id: "123", awayTeam: "Houston", homeTeam: "LSU", status: "open", picks: {} } as import("../lib/season").GenesisPickMatchup;
  f.room.genesisPicks = { matchups: [m, {...m,seasonWeek:3}, {...m,status:"settled"}, {...m,awayTeam:"Baylor"}] };
  const room = setCpu(f.room, "Houston", true);
  assert.equal(setCpu(room, "Houston", true), room);
  assert.deepEqual(room.genesisPicks?.matchups.map(g=>g.status), ["voided","open","settled","open"]);
  assert.equal(m.status, "open");
  assert.equal(cpuAt(room, "Houston", 3), false);
  assert.equal(cpuAt(room, "Houston", 4), true);
  assert.equal(cpuAt(room, "Houston", 19), true);
  assert.equal(cpuAt({...room, seasonYear:2030}, "Houston", 4), false);
  const restored = setCpu({...room,currentWeek:6}, "Houston", false);
  assert.equal(cpuAt(restored, "Houston", 5), true);
  assert.equal(cpuAt(restored, "Houston", 6), false);
  assert.equal(setCpu(restored, "Houston", false), restored);
});

import { preAdvance } from "../lib/preAdvance";
test("Pre-advance sync preserves existing RTA, grades and week while highlighting pending lines, holds and missing finals", () => {
  const {room,snap,league,now}=gameWatch();
  const before=structuredClone(room);
  const {next,data}=preAdvance(room,snap,league,{},now);
  assert.deepEqual(room,before);
  assert.equal(next.currentWeek,1);
  assert.equal(data.saved,true);
  assert.equal(data.complete,false);
  assert.equal(data.pending,1);
  assert.equal(data.partial,true);
  assert.equal(next.genesisPicks,room.genesisPicks);
  assert.equal(next.extensionRequests,room.extensionRequests);
  assert.ok(next.readyPlayerIdsByWeek[1].includes(2));
  assert.equal(next.readySourcesByWeek?.[1][1],"In game");
  assert.equal(next.lastWeekReview?.stage,1);
  assert.match(data.alerts.join(" "),/Missing finals/);
  assert.match(data.alerts.join(" "),/grading/);
  assert.match(data.alerts.join(" "),/Extension/);
  const again=preAdvance(next,snap,league,{},now);
  assert.equal(again.data.added,0);
  assert.deepEqual(again.next.readyPlayerIdsByWeek,next.readyPlayerIdsByWeek);
  assert.equal(preAdvance(room,snap,league,{},now+3700000).next,room);
  assert.throws(()=>preAdvance({...room,currentWeek:0},snap,league,{},now),/already on/);
});
test("Final mismatch and reversed home/away are checked without touching a settled ticket",()=>{
  const {room,snap,league,now,game}=gameWatch();
  snap.schedule.data[0].played=true;
  const settled={...game,status:"settled" as const,awayTeam:"LSU",homeTeam:"Baylor",finalAwayScore:23,finalHomeScore:24};
  const current={...room,genesisPicks:{matchups:[settled]}};
  const check=()=>preAdvance(current,snap,league,{},now).data;
  assert.doesNotMatch(check().alerts.join(" "),/disagrees/);
  settled.finalAwayScore=22;
  assert.match(check().alerts.join(" "),/disagrees/);
  assert.equal(settled.finalAwayScore,22);
});
test("SportsCenter only adds graded line summaries from the recap week",async()=>{
 const {read,build}=awardsFixture();
 const news=build(),awards=await read();
 const card=sportsCenterCard({...news,modelSummaries:[[],["Favorites 1–2–0 ATS"],["Future line"]]},awards);
 assert.match(JSON.stringify(card),/Favorites 1–2–0 ATS/);
 assert.match(JSON.stringify(card),/view=model&week=1/);
 assert.doesNotMatch(JSON.stringify(card),/Future line/);
});

import { postReady, seedReadyNotices, sweepReady } from "../lib/readyNotice";
import type { DiscordMessage } from "../lib/discordMessages";
function noticeHarness() {
  const objects = new Map<string, Buffer>();
  const db = {
    storage: {
      getBucket: async () => ({ data: { public: false } }),
      from: () => ({
        list: async (folder: string) => ({
          data: [...objects.keys()]
            .filter((path) => !folder || path.startsWith(folder + "/"))
            .map((path) => ({ name: path.split("/").pop() })),
        }),
        download: async (key: string) => ({
          data: objects.has(key)
            ? { text: async () => objects.get(key)!.toString() }
            : null,
        }),
        upload: async (key: string, b: Buffer) => {
          if (objects.has(key)) return { error: "Duplicate" };
          objects.set(key, b);
          return { error: null };
        },
      }),
    },
  } as unknown as Parameters<typeof postReady>[0];
  const out: DiscordMessage[] = [];
  const send = async (msg: DiscordMessage) => {
    out.push(msg);
    return { ok: true as const };
  };
  return { objects, db, out, send };
}
test("RTA posts silently for commissioner, Discord and website, once per team each week", async () => {
  const { db, out, send, objects } = noticeHarness();
  objects.set("start.json", Buffer.from("[]"));
  const { room } = opener();
  let data: SeasonData = room;
  const sources = ["Commissioner", "Discord", "Website"] as const;
  for (const [i, source] of sources.entries()) {
    const id = i + 1;
    data = setReadySource(data, id, 1, source);
    assert.equal(await postReady(db, data, id, send), "posted");
    assert.equal(
      await postReady(db, setReadySource(data, id, 1, "Discord"), id, send),
      "already",
    );
    assert.equal(out[i].flags, 4096);
    assert.deepEqual(out[i].allowed_mentions, { parse: [] });
    assert.equal(out[i].enforce_nonce, true);
    assert.match(out[i].nonce!, /^[a-f0-9]{24}$/);
    assert.match(out[i].embeds[0].footer!.text, new RegExp(source));
    assert.match(out[i].embeds[0].description!, /Week 0/);
  }
  assert.equal(out.length, 3);
  const next = setReadySource({ ...data, currentWeek: 2 }, 1, 2, "Website");
  assert.equal(await postReady(db, next, 1, send), "posted");
  assert.notEqual(out[3].nonce, out[0].nonce);
  assert.equal(
    buildDiscordMessage({
      type: "extension_denied",
      plannedAdvanceTime: "Tomorrow",
      seasonTitle: "Demo",
      week: 1,
      playerName: "Coach",
    })?.flags,
    undefined,
  );
});
test("No retroactive announcements, no duplicate console RTA, no stale or wrong-week notices", async (t) => {
  const { room, snap, league, now } = opener();
  t.mock.method(Date, "now", () => now);
  const { db, out, send } = noticeHarness();
  snap.members.data[0].ready_to_advance = false;
  assert.equal(await seedReadyNotices(db, room, snap, league), 3);
  assert.equal(await sweepReady(db, room, snap, league, send), "already");
  snap.members.data[0].ready_to_advance = true;
  assert.equal(await seedReadyNotices(db, room, snap, league), 3);
  await sweepReady(db, { ...room, currentWeek: 2 }, snap, league, send);
  await sweepReady(db, room, snap, league + 1, send);
  await sweepReady(db, setCpu(room, "Baylor", true), snap, league, send);
  assert.equal(out.length, 0);
  assert.equal(await sweepReady(db, room, snap, league, send), "posted");
  assert.match(out[0].embeds[0].footer!.text, /In game/);
  assert.equal(
    await postReady(db, setReadySource(room, 1, 1, "Commissioner"), 1, send),
    "already",
  );
  assert.equal(out.length, 1);
});
test("A failed RTA post is retried only for a saved, active check-in", async () => {
  const { room, league } = opener();
  const { db, out, send, objects } = noticeHarness();
  const marked = setReadySource(
    { ...room, readyPlayerIdsByWeek: {} },
    1,
    1,
    "Commissioner",
  );
  assert.equal(await postReady(db, marked, 1, send), "pending");
  objects.set("start.json", Buffer.from("[]"));
  assert.equal(
    await postReady(db, marked, 1, async () => ({
      ok: false,
      error: "rate limit",
    })),
    "pending",
  );
  assert.equal(
    await postReady(db, setCpu(marked, "Baylor", true), 1, send),
    "skipped",
  );
  assert.equal(
    await sweepReady(
      db,
      setReadySource(marked, 1, 1, null),
      undefined,
      league,
      send,
    ),
    "skipped",
  );
  assert.equal(out.length, 0);
  assert.equal(await sweepReady(db, marked, undefined, league, send), "posted");
  assert.equal(
    await sweepReady(db, marked, undefined, league, send),
    "already",
  );
  assert.equal(out.length, 1);
});

import { ruleGame, reportDisconnect, InvalidRuling } from "../lib/ruleGame";
import { techRuling } from "./techRuling";
import { lineEvidence } from "../lib/lineForm";
import {
  settleGenesisMatchupByScore,
  voidGenesisMatchup,
  buildGenesisMatchupComponents,
} from "../lib/genesisPicks";
import { genesisRoom as liveRoom } from "../lib/genesisRelease";
test("Disconnect holds persist through sync and stale forms. Replay completion requires commissioner approval", () => {
  const { room, game, now } = gameWatch();
  const held = reportDisconnect(room, game, stamp)!;
  const m = held.genesisPicks!.matchups[0];
  assert.equal(m.status, "locked");
  assert.equal(reportDisconnect(held, m), null);
  assert.equal(
    advanceWatch(held, m, now, null, {
      key: 4,
      away: 52,
      home: 7,
      updated: now,
    }),
    held,
  );
  assert.ok("error" in settleGenesisMatchupByScore(held, m.id, 52, 7));
  assert.ok("error" in voidGenesisMatchup(held, m.id, "force_win"));
  assert.ok(
    buildGenesisMatchupComponents(liveRoom, game)[0].components.some(
      (c) => c.label === "Report disconnect",
    ),
  );
  const input = {
    id: m.id,
    note: "Game disconnected",
    kind: "replay" as const,
  };
  const retry = ruleGame(held, input);
  const replay = ruleGame(retry, {
    ...input,
    kind: "played",
    away: 14,
    home: 24,
  });
  assert.equal(replay.genesisPicks!.matchups[0].ruling?.kind, "played");
  assert.equal(replay.genesisPicks!.matchups[0].previousRulings?.length, 2);
  assert.deepEqual(replay.genesisPicks!.matchups[0].picks, game.picks);
  assert.throws(
    () => ruleGame(replay, { ...input, kind: "void" }),
    InvalidRuling,
  );
  for (const kind of ["force", "forfeit", "void"] as const) {
    const result = ruleGame(held, { ...input, kind, winner: game.homeTeam });
    const final = result.genesisPicks!.matchups[0];
    assert.equal(final.status, "voided");
    assert.equal(
      final.ruling?.winner,
      kind === "void" ? undefined : game.homeTeam,
    );
    assert.equal(lineEvidence(result, undefined, 1).games.length, 0);
  }
  assert.throws(
    () => ruleGame(held, { ...input, kind: "force", winner: "Wrong" }),
    InvalidRuling,
  );
  assert.throws(
    () => ruleGame(held, { ...input, clock: "7:89", quarter: "Q2" }),
    InvalidRuling,
  );
  assert.throws(
    () =>
      ruleGame(held, { ...input, stream: "https://twitch.tv.example.org/x" }),
    InvalidRuling,
  );
});
test("Commissioner score supersedes a different EA result once, carries half line weight and is marked in SportsCenter", () => {
  const { room, game, league, now, snap } = gameWatch();
  const accepted = ruleGame(room, {
    id: game.id,
    kind: "accept",
    away: 35,
    home: 28,
    note: "Disconnect",
    quarter: "Q4",
    clock: "0:12",
  });
  const match = accepted.genesisPicks!.matchups[0];
  assert.equal(match.atsWinner, "away");
  assert.equal(match.finalAwayScore, 35);
  snap.schedule.data[0].played = true;
  const prior = preAdvance(accepted, snap, league, {}, now).data;
  assert.ok(!prior.alerts.some((s) => s.includes("disagrees")));
  assert.match(prior.games.find((g) => g.away === "Baylor")!.market, /35–28/);
  assert.deepEqual(
    buildBook(accepted, snap, league, now).events.find(
      (e) => e.away.name === "Baylor",
    )!.score,
    { away: 35, home: 28 },
  );
  const { f, src } = historical();
  f.room.genesisPicks = accepted.genesisPicks;
  const history = leagueHistory(f.room, f, src, league);
  const finals = history.games.filter((g) => g.year === 2029 && g.order === 0);
  assert.equal(finals.length, 1);
  assert.equal(finals[0].a.score, 35);
  assert.match(history.rulings[0].ea, /31–21/);
  const form = lineEvidence(f.room, f, 1).games.filter(g=>g.year===2029);
  assert.equal(form.length, 1);
  assert.equal(form[0].weight, 0.5);
  assert.equal(form[0].actual, 7);
  const news = buildNews(f.room, f, league, now);
  const card = sportsCenterCard(news, null, null, 0);
  assert.match(JSON.stringify(card), /Disconnect/);
  assert.equal(f.schedule.data[0].away.score, 31);
});
test("Week 3 metadata migration is exact, idempotent, orientation independent and payout neutral", () => {
  const { game, room } = gameWatch();
  const m = {
    ...game,
    status: "settled" as const,
    awayTeam: "Michigan State",
    homeTeam: "Georgia Tech",
    seasonWeek: 4,
    finalAwayScore: 28,
    finalHomeScore: 35,
  };
  const draft = { ...room, genesisPicks: { matchups: [m] } };
  const next = techRuling(draft).next!;
  assert.equal(next.genesisPicks?.matchups[0].ruling?.kind, "accept");
  assert.equal(techRuling(next).next, undefined);
  assert.throws(
    () =>
      ruleGame(next, {
        id: m.id,
        kind: "accept",
        note: "test",
        away: 29,
        home: 35,
      }),
    InvalidRuling,
  );
  for (const change of [
    { seasonYear: 2030 },
    { seasonWeek: 3 },
    { finalHomeScore: 34 },
    { status: "locked" as const },
  ]) {
    assert.equal(
      techRuling({
        ...draft,
        genesisPicks: { matchups: [{ ...m, ...change }] },
      }).next,
      undefined,
    );
  }
});

import { waitingForAdvance } from "../lib/postAdvance";
test("Post Advance Check shows Colorado as a projection while the active period is Cincinnati", () => {
  const f = indexedCalendar();
  const c = seasonCalendar(f.league, f.members, f.schedule);
  const snap = {
    schedule: f.schedule,
    league: c.league,
    members: c.members,
    standings: { ...f.standings, period: c.period(f.standings.period) },
  };
  const before = structuredClone(snap);
  const pending = waitingForAdvance(f.room, snap, 4242, Date.parse(stamp));
  assert.equal(pending?.from, "Week 3");
  assert.equal(pending?.next, "Week 4");
  assert.deepEqual(pending?.cpu, ["Baylor at Colorado"]);
  assert.ok(pending && !("revision" in pending) && !("jobs" in pending));
  assert.deepEqual(snap, before);
  f.league.data.season_text = f.league.data.current_period!.season_text =
    f.members.period.season_text = "2029 Wk 5";
  f.members.data[0].opponent = "Colorado";
  const updated = seasonCalendar(f.league, f.members, f.schedule);
  assert.equal(waitingForAdvance(f.room, { ...snap, league:updated.league, members:updated.members }, 4242, Date.parse(stamp)), null);
});
test("Post Advance Check projects only next week's PvPs and never changes existing picks", () => {
  const { room, snap, league, now } = opener();
  snap.schedule.data.push({
    ...snap.schedule.data[0],
    key: 999,
    week: 1,
    displayed_week: "Week 1",
  });
  const before = structuredClone(room);
  const pending = waitingForAdvance(room, snap, league, now);
  assert.equal(pending?.matchups.length, 1);
  assert.ok(pending?.matchups[0].line);
  assert.deepEqual(room, before);
  room.currentWeek = 0;
  assert.equal(waitingForAdvance(room, snap, league, now), null);
});
import { statusCheck } from "../lib/leagueOps";
test("Operations points to post-advance approval when Dynasty is ahead without arming ready alerts", () => {
  const {room, snap, league, now} = opener();
  room.currentWeek = 0;
  const status = statusCheck(room, snap, league, now);
  assert.equal(status.advancedTo, "Week 0");
  assert.equal(status.ready, false);
  assert.equal(status.valid, false);
  assert.deepEqual(status.gameReady, []);
  assert.match(status.issues.join(" "), /Post Advance Check/);
});

import { weekChannels } from "../lib/discordWeekChannels";
import { weeklyText } from "../lib/weeklyText";
test("Resolve one permanent channel per destination only in the live guild", () => {
  const guild="123456789012345678";
  const a={type:5,guild_id:guild,id:"123456789012345679",name:"📢┃advance-time"};
  const w={...a,type:0,id:"123456789012345680",name:"weekly-preview"};
  assert.deepEqual(weekChannels(guild,[a,w,{...w,guild_id:"another"}]),{advance:a.id,weekly:w.id});
  assert.equal(weekChannels(guild,[a,w,{...w,id:"123456789012345681"}]).weekly,null);
  assert.equal(weekChannels(guild,[a,{...w,type:11}]).weekly,null);
  assert.throws(()=>weekChannels("1584385921405554800",[a,w]));
});
test("The server blocks missing deadlines even if RTA is deselected and preserves real window times",()=>{
  const f=weekOneOpener();
  const startAt="2029-10-03T23:00:00.000Z", endAt="2029-10-04T02:00:00.000Z";
  for(const options of [{},{prompt:false},{deadline:"  "},{deadline:"Not set"},{deadline:"TBD"},{deadline:"—"},{startAt:stamp},{startAt,endAt:startAt},{startAt,endAt:""},{startAt:endAt,endAt:startAt}]){
    const p=prepareWeek({...f,options});
    assert.ok(p.data.blockers.length);
    assert.throws(()=>verifyApproval(p,p.data.revision));
  }
  const p=prepareWeek({...f,options:{startAt,endAt}});
  assert.equal(p.target.advanceWindow?.exactAt,endAt);
  assert.equal(p.target.advanceWindow?.startsAt,startAt);
  assert.match(p.message.content!,/7:00.*10:00/);
  verifyApproval(p,p.data.revision);
  const single=prepareWeek({...f,options:{startAt}});
  verifyApproval(single,single.data.revision);
  assert.throws(()=>verifyApproval(single,p.data.revision));
  const custom=prepareWeek({...f,options:{deadline:"After the last PvP finishes"}});
  assert.equal(custom.target.advanceWindow?.customText,"After the last PvP finishes");
  verifyApproval(custom,custom.data.revision);
  const missing=prepareWeek({...f,options:{startAt},weeklyChannel:null});
  assert.throws(()=>verifyApproval(missing,missing.data.revision));
});
test("Long SportsCenter recaps break between sections with all text preserved",()=>{
  const recap=prepareWeek(weekOneOpener()).data.check.recap!;
  const fields=Array.from({length:6},(_,i)=>({name:"Award "+i,value:"season ".repeat(135)+i}));
  const posts=weeklyText("Week 1",2029,"",{...recap,fields});
  assert.ok(posts.length>1 && posts.every(p=>p.length<=2000));
  for(const f of fields) assert.ok(posts.some(p=>p.includes("### "+f.name+"\n"+f.value)));
});
test("Simulated release sends only buttons and timing to RTA and reviewed plain posts to the weekly channel",async t=>{
  const old={...process.env};
  const advance="123456789012345678",weekly="123456789012345679";
  Object.assign(process.env,{
    VERCEL_ENV:"production",VERCEL_GIT_COMMIT_REF:"main",GENESIS_RELEASE_MODE:"members",GENESIS_WEEK_PUBLISH:"enabled",
    GENESIS_ROOM_ID:genesisRoom,GENESIS_LEAGUE_ID:"4242",DYNASTY_API_KEY:"mock",SUPABASE_SERVICE_ROLE_KEY:"mock",
    NEXT_PUBLIC_SUPABASE_URL:"https://fixture.invalid",NEXT_PUBLIC_SUPABASE_ANON_KEY:"mock",DISCORD_CHANNEL_ID:advance,
    DISCORD_BOT_TOKEN:"mock",DISCORD_APPLICATION_ID:"mock",DISCORD_PUBLIC_KEY:"mock",CRON_SECRET:"mock"
  });
  t.after(()=>{process.env=old});
  const sent:{path:string;body:import("../lib/discordMessages").DiscordMessage}[]=[];
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    sent.push({path:String(url),body:JSON.parse(String(init.body))});
    return Response.json({id:"fixture"});
  });
  const f={...weekOneOpener(),weeklyChannel:weekly};
  const draft=prepareWeek(f);
  const options={deadline:"After the last PvP",lines:draft.jobs.map(job=>({key:job.key,include:false,neutral:false}))};
  const plan=prepareWeek({...f,options});
  assert.equal(plan.jobs.length,0);
  const saved:WeeklyRoom[]=[];
  const save=async(r:WeeklyRoom)=>{saved.push(r)};
  await assert.rejects(publishWeek(draft,draft.data.revision,save));
  assert.equal(saved.length,0);
  const other=prepareWeek({...f,options,weeklyChannel:"123456789012345680"});
  await assert.rejects(publishWeek(other,plan.data.revision,save));
  assert.equal(sent.length,0);
  await publishWeek(plan,plan.data.revision,save);
  assert.ok(sent[0].path.endsWith(advance+"/messages"));
  assert.ok(sent[0].body.components?.length);
  assert.deepEqual(sent[0].body.embeds,[]);
  assert.match(sent[0].body.content!,/After the last PvP/);
  assert.ok(sent.length>=3);
  assert.deepEqual(sent.slice(1).map(x=>x.body.content),plan.data.check.posts);
  for(const post of sent.slice(1)){
    assert.ok(post.path.endsWith(weekly+"/messages"));
    assert.deepEqual(post.body.embeds,[]);
    assert.deepEqual(post.body.allowed_mentions.parse,[]);
    assert.equal(post.body.components,undefined);
    assert.equal(post.body.enforce_nonce,true);
  }
  const after=saved.at(-1)!;
  assert.ok(Object.values(after.weekDeliveries!).every(x=>x==="posted"));
  const replay=prepareWeek({...f,room:after,options:{prompt:true}});
  assert.equal(replay.data.check.posts.length,0);
  assert.equal(replay.data.check.include,false);
});
