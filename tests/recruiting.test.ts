import { recruitingCards } from "../lib/discordOutbox";
import { blank } from "../lib/roomPreview";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { RecruitEvent, Recruit, RecruitingClass } from "cfb27-dynasty";
import { buildCenter, updatePoll, eventDraft } from "../lib/recruiting";
import { GET } from "../app/api/genesis/recruiting/route";
import { GET as scheduled } from "../app/api/genesis/recruiting/scheduled/route";
import { proxy } from "../proxy";
import { NextRequest } from "next/server";

const now = Date.parse("2026-12-20T18:00:00Z");
const teams = ["Baylor", "LSU", "California"];
const room = {
  seasonYear: 2029,
  players: teams.map((team, id) => ({ id, team, name: "Private Coach " + id })),
};
const lookup = (s?: string) => teams.find((t) => t === s);
const example: RecruitEvent = {
  prospect_key: 10,
  name: "R. Jones",
  period_id: 30,
  season_text: "2029 Wk 3",
  kind: "commit",
  stars: 5,
  national_rank: 2,
  position: "QB",
  transfer: false,
  school: { team_id: 1, name: "Baylor" },
};
function fixture(events: RecruitEvent[] = []) {
  const period = {
    id: 30,
    season: 2029,
    season_text: "2029 Wk 3",
    first_seen_at: "",
    last_seen_at: "",
  };
  const base = { league_id: 444, data_version: 32 };
  const target = {
    ...example,
    committed: false,
    signed: false,
    dev_trait: "Elite",
    school: null,
    top_schools: [{ name: "Cal" }, { name: "LSU" }, { name: "Cal" }],
  } as unknown as Recruit;
  const rank = {
    name: "LSU",
    rank: 1,
    commits: { total: 1, five_star: 1, four_star: 0 },
  } as RecruitingClass;
  const league = {
    ...base,
    data: {
      league_id: 444,
      status: "active",
      calendar_year: 2029,
      season_text: period.season_text,
      name: "Demo",
      last_sync_at: new Date(now).toISOString(),
      last_sync_status: "ok",
      seasons: [2029],
      current_period: period,
    },
  };
  const board = {
    ...base,
    period,
    data: [
      target,
      {
        ...target,
        prospect_key: 9,
        signed: true,
        committed: true,
        school: example.school,
      },
    ],
  };
  const classes = { ...base, period, data: [rank] };
  const changes = { ...base, season: 2029, data: events };
  const build = (at = now) =>
    buildCenter(
      {
        league,
        feeds: [
          { status: "fulfilled", value: board },
          { status: "fulfilled", value: classes },
          { status: "fulfilled", value: changes },
        ],
      },
      room,
      444,
      at,
    );
  return { build, league, board, classes, changes };
}
test("School aliases match, shared targets are unique, commitments and signed traits are separate", () => {
  const view = fixture().build();
  assert.equal(view.battles, 1);
  assert.equal(view.commitCount, 1);
  assert.equal(view.rows[0].trait, null);
  assert.equal(view.rows[1].trait, "Elite");
  assert.deepEqual(view.rows[0].targets, ["California", "LSU"]);
  assert.match(view.digest, /Top classes/);
  assert.doesNotMatch(JSON.stringify(view), /Private Coach/);
});
test("Discord focuses on Genesis changes with no mentions or private data", () => {
  assert.equal(eventDraft(example, lookup)?.kind, "Five-star commitment");
  assert.equal(
    eventDraft({ ...example, previous_school: "LSU" }, lookup)?.kind,
    "Flip",
  );
  assert.equal(
    eventDraft(
      { ...example, kind: "decommit", school: null, previous_school: "Baylor" },
      lookup,
    )?.kind,
    "Decommitment",
  );
  assert.equal(
    eventDraft({ ...example, kind: "sign" }, lookup)?.kind,
    "Signing",
  );
  assert.equal(
    eventDraft({ ...example, transfer: true, transfer_from: "LSU" }, lookup)
      ?.kind,
    "Transfer",
  );
  assert.equal(
    eventDraft({ ...example, school: { name: "CPU", team_id: 4 } }, lookup),
    null,
  );
  assert.doesNotMatch(
    eventDraft({ ...example, name: "@everyone <@123>\n" }, lookup)!.body,
    /@|<|>/,
  );
});
test("No historical flood on startup or cache loss, repeat events deduplicate, and periods reset", () => {
  const f = fixture([example, example]);
  const a = updatePoll(f.build(), null);
  assert.equal(a.alerts.length, 0);
  assert.equal(a.seen.length, 1);
  f.changes.data.unshift({ ...example, kind: "sign" });
  const b = updatePoll(f.build(now + 500), a);
  assert.equal(b.alerts.length, 1);
  const room = blank(2029, 4);
  assert.equal(recruitingCards(room, null, a), room);
  const queued = recruitingCards(room, a, b);
  assert.equal(queued.messages[0].channel, "recruiting");
  assert.match(queued.messages[0].text, /Jones/);
  assert.equal(recruitingCards(queued, a, b), queued);
  assert.equal(updatePoll(f.build(now + 2000), b).alerts.length, 1);
  assert.equal(updatePoll(f.build(now + 2000), null).alerts.length, 0);
  assert.equal(
    updatePoll(f.build(now + 2000), { ...b, season: 2028 }).alerts.length,
    0,
  );
  assert.deepEqual(updatePoll(f.build(), b), b);
});
test("Wrong season, league, version and stale snapshots cannot create alerts", () => {
  const f = fixture();
  f.board.league_id++;
  assert.throws(() => f.build());
  const g = fixture();
  g.changes.season--;
  assert.throws(() => g.build());
  const h = fixture();
  h.classes.data_version++;
  assert.throws(() => h.build());
  assert.throws(() => updatePoll(fixture().build(now + 86400001), null));
});
test("Recruiting endpoints require the room owner or cron secret and perform only reads against external systems", async () => {
  const env = { ...process.env },
    original = global.fetch;
  try {
    Object.assign(process.env, {
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "preview/genesis-dynasty-sync",
      NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "fixture-admin",
      CRON_SECRET: "fixture-cron",
      GENESIS_ROOM_ID: "room",
      GENESIS_LEAGUE_ID: "444",
      DYNASTY_API_KEY: "fixture-key",
    });
    const f = fixture();
    f.league.data.last_sync_at = new Date().toISOString();
    let owner = false;
    const routes: Record<string, unknown> = {
      "/v1/league": f.league,
      "/v1/schedule": {
        league_id: 444,
        data_version: 32,
        season: 2029,
        data: [],
      },
      "/v1/members": {
        league_id: 444,
        data_version: 32,
        period: f.league.data.current_period,
        data: [],
      },
      "/v1/periods": {
        league_id: 444,
        data_version: 32,
        data: [f.classes.period],
      },
      "/v1/recruits": f.board,
      "/v1/recruits/classes": f.classes,
      "/v1/recruits/commits": f.changes,
    };
    let reads = 0;
    global.fetch = async (input, init) => {
      const req = new Request(input, init),
        u = new URL(req.url);
      assert.equal(req.method, "GET");
      if (u.host === "example.invalid") {
        if (u.pathname === "/auth/v1/user")
          return Response.json({ id: owner ? "owner" : "other" });
        assert.equal(u.pathname, "/rest/v1/seasons");
        assert.equal(u.searchParams.get("id"), "eq.room");
        return Response.json(
          u.searchParams.get("user_id") === "eq.other"
            ? []
            : [{ season_data: room }],
        );
      }
      assert.equal(u.host, "dynasty.prestonchoate.dev");
      assert.equal(req.headers.get("authorization"), "Bearer fixture-key");
      reads++;
      return Response.json(routes[u.pathname]);
    };
    const req = (token = "") =>
      new Request("https://app.invalid/api/genesis/recruiting", {
        headers: token ? { authorization: "Bearer " + token } : {},
      });
    assert.equal((await GET(req())).status, 401);
    assert.equal((await GET(req("other"))).status, 403);
    assert.equal((await scheduled(req("other"))).status, 401);
    assert.equal(reads, 0);
    owner = true;
    const response = await GET(req("owner"));
    assert.equal(response.status, 200);
    assert.equal(reads, 7);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.doesNotMatch(await response.text(), /fixture-|Private Coach/);
    assert.deepEqual(await (await scheduled(req("fixture-cron"))).json(), {
      ok: true,
    });
    assert.equal(
      proxy(new NextRequest(req().url, { method: "POST" })).status,
      403,
    );
    process.env.VERCEL_ENV = "production";
    assert.equal((await scheduled(req("fixture-cron"))).status, 404);
  } finally {
    process.env = env;
    global.fetch = original;
  }
});

import { classTables, classLines } from "../lib/classMovement";
import type { RecruitingClassesResponse } from "cfb27-dynasty";

test("Top ten user classes show changes in national rank only against the preceding week", () => {
  const f = fixture();
  const teams = [
    "CPU",
    "Houston",
    "Baylor",
    "LSU",
    ...Array.from({ length: 10 }, (_, i) => "Team" + i),
  ];
  const now: RecruitingClassesResponse = {
    ...f.classes,
    data: teams
      .map((name, i) => ({
        ...f.classes.data[0],
        name,
        team_key: 21 + i,
        class_year: 2029,
        rank: i + 2,
      }))
      .reverse(),
  };
  const past = {
    ...now,
    period: { ...now.period, id: 29, season_text: "2029 Wk 2" },
    data: now.data.map((t) => ({
      ...t,
      rank: t.name === "Baylor" ? 7 : t.name === "LSU" ? 3 : t.rank,
    })),
  };
  const lookup = (_week: number, team: string) =>
    ["CPU", "Houston"].includes(team) ? undefined : team;
  const table = classTables(now, [past], lookup)[0];
  assert.equal(table.rows.length, 10);
  assert.deepEqual(classLines(table).slice(0, 3), [
    "Baylor #4 (+3)",
    "LSU #5 (-2)",
    "Team0 #6 (0)",
  ]);
  for (const other of [
    { ...past, period: { ...past.period, season_text: "2029 Wk 1" } },
    { ...past, league_id: 20 },
    { ...past, data: past.data.map((t) => ({ ...t, class_year: 2028 })) },
  ])
    assert.equal(
      classLines(classTables(now, [other], lookup)[0])[0],
      "Baylor #4 (—)",
    );
});
