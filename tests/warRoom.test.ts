import { bindWarOwner, matchesWarOwner } from "../lib/warOwner";
import { test } from "node:test";
import assert from "node:assert/strict";
import { GET as home } from "../app/api/genesis/home/route";
import { GET, PUT } from "../app/api/genesis/war-room/route";
import { genesisRoom } from "../lib/genesisRelease";
import {
  blankNotes,
  changeNotes,
  nationalBoard,
  priority,
  target,
  type WarData,
} from "../lib/warRoom";
import { modeTab } from "../lib/dashboardMode";
import { leagueReturnUrl } from "../lib/leagueNavigation";
import type { Recruit, RecruitsResponse, LeagueResponse } from "cfb27-dynasty";
const period = { season: 2029, id: 31, season_text: "Week 4" };
const ids = { league_id: 1234, data_version: 77 };
const league = {
  ...ids,
  data: {
    league_id: 1234,
    current_period: period,
    season_text: period.season_text,
  },
} as LeagueResponse;
const prospect = {
  prospect_key: 12,
  stars: 5,
  committed: false,
  signed: false,
  school: null,
  name: "Test Prospect",
  national_rank: 8,
  position: "QB",
  state: "TX",
  hometown: "Houston, TX",
  stage: "Open",
  top_schools: [
    { name: "Baylor", influence_this_week: 17 },
    { name: "Texas", influence_this_week: 0 },
  ],
} as Recruit;
function sample(...patches: Partial<Recruit>[]) {
  return {
    ...ids,
    period,
    data: patches.map((p) => ({ ...prospect, ...p })),
  } as RecruitsResponse;
}
const rows = nationalBoard(
  league,
  sample(
    {},
    { state: "LA", prospect_key: 2 },
    { state: "CT", prospect_key: 3 },
  ),
  2029,
);
const board: WarData = {
  rows,
  year: 2029,
  week: 5,
  period: 31,
  current: "Week 4",
  label: "Week 4",
  stale: false,
  notes: blankNotes(),
  revision: 0,
};
test("War Room owner link survives the sign-in redirect", () => {
  assert.equal(modeTab("war-room"), "war-room");
  assert.equal(
    leagueReturnUrl("/commissioner#war-room", "https://example.org"),
    "https://example.org/commissioner?leagueSection=war-room",
  );
});
test("Only unsigned, uncommitted 4/5-star recruits from the matching feed are considered", () => {
  const input = sample(
    {},
    { stars: 3 },
    { transfer: true },
    { committed: true },
    { signed: true },
    { stage: "Verbal" },
    { school: { name: "Other" } as Recruit["school"] },
  );
  assert.equal(nationalBoard(league, input, 2029).length, 1);
  for (const change of [
    { league_id: 42 },
    { data_version: 31 },
    { period: { ...input.period, season: 2030 } },
  ])
    assert.throws(() => nationalBoard(league, { ...input, ...change }, 2029));
});
test("Quiet requires complete rival data and is independent of offer status", () => {
  const rows = nationalBoard(
    league,
    sample(
      {},
      ...[
        [{ name: "Baylor" }],
        [],
        [{ name: "Texas" }],
        [{ name: "Texas", influence_this_week: 27 }],
        [{ influence_this_week: 0 }],
      ].map((top_schools) => ({ top_schools })),
    ),
    2029,
  );
  assert.deepEqual(
    rows.map((r) => r.quiet),
    [true, false, false, false, false, false],
  );
  assert.equal(rows[0].baylor, 1);
  assert.ok(rows.every((r) => target(r, board).offer === "unknown"));
});
test("Region decisions apply to the city only and support custom coach tiers", () => {
  const tx = target(rows[0], board);
  assert.ok(tx.possible);
  assert.equal(tx.tier, 0);
  assert.equal(target(rows[1], board).tier, 1);
  assert.equal(target(rows[2], board).pipeline, false);
  assert.equal(
    changeNotes(
      board.notes,
      { kind: "town", town: tx.town, value: "South Georgia" },
      5,
    ),
    null,
  );
  assert.equal(
    changeNotes(
      board.notes,
      { kind: "tier", region: "East Texas", value: 6 },
      5,
    ),
    null,
  );
  const notes = changeNotes(
    board.notes,
    { kind: "town", town: tx.town, value: "North Texas" },
    5,
  )!;
  assert.equal(target(rows[0], { ...board, notes }).tier, 3);
  const boosted = changeNotes(
    notes,
    { kind: "tier", region: "North Texas", value: 5 },
    5,
  )!;
  assert.equal(target(rows[0], { ...board, notes: boosted }).tier, 5);
  assert.equal(
    target({ ...rows[0], home: "Dallas" }, { ...board, notes: boosted }).tier,
    0,
  );
});
test("Offer checks expire at an advance or stale snapshot, pins survive", () => {
  const pinned = changeNotes(
    board.notes,
    { kind: "pin", id: 12, value: true },
    5,
  )!;
  const notes = changeNotes(
    pinned,
    { kind: "offer", period: 31, value: "none", id: 12 },
    5,
  )!;
  const t = target(rows[0], { ...board, notes });
  assert.equal(t.offer, "none");
  assert.ok(priority(t, target(rows[1], board)) < 0);
  for (const patch of [{ week: 6 }, { period: 32 }, { stale: true }]) {
    const newer = target(rows[0], { ...board, notes, ...patch });
    assert.equal(newer.offer, "unknown");
    assert.equal(newer.pin, true);
  }
});
test("War Room verifies the actual season owner before reading Dynasty or private notes, for GET and PUT", async (t) => {
  const old = { ...process.env };
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    GENESIS_RELEASE_MODE: "members",
    GENESIS_WEEK_PUBLISH: "enabled",
    GENESIS_ROOM_ID: genesisRoom,
    GENESIS_LEAGUE_ID: "1234",
    DYNASTY_API_KEY: "fixture",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture",
    DISCORD_CHANNEL_ID: "fixture",
    DISCORD_BOT_TOKEN: "fixture",
    DISCORD_APPLICATION_ID: "fixture",
    DISCORD_PUBLIC_KEY: "fixture",
    CRON_SECRET: "fixture",
  });
  t.after(() => {
    process.env = old;
  });
  let user = "coach";
  let host = "owner";
  let privateCalls = 0;
  let upload = "";
  t.mock.method(globalThis, "fetch", async (u: string) => {
    const path = new URL(u).pathname;
    if (path.endsWith("/auth/v1/user"))
      return Response.json({ id: user, is_anonymous: user === "guest" });
    if (path.endsWith("/seasons"))
      return Response.json([
        {
          id: genesisRoom,
          user_id: host,
          season_data: { seasonYear: 2029, currentWeek: 5 },
        },
      ]);
    if (path.endsWith("/season_participants"))
      return Response.json([{ user_id: user, player_name: "Baylor" }]);
    privateCalls++;
    if (path.includes("/bucket/")) return Response.json({ public: false });
    if (path.endsWith("/owner-v1.json"))
      return Response.json({ room: genesisRoom, owner: "owner" });
    if (path.includes("/object/list/")) return Response.json([]);
    if (path.includes("/object/genesis-league-desk/")) {
      upload = path;
      return Response.json({ Key: "stored" });
    }
    if (path.endsWith("/league")) return Response.json(league);
    if (path.endsWith("/recruits")) return Response.json(sample({}));
    if (path.endsWith("/members") || path.endsWith("/schedule"))
      return Response.json({ ...ids, period, season: 2029, data: [] });
    throw Error(path);
  });
  const req = (token = true, write = false, revision = 0) =>
    new Request("https://fixture.invalid/api/genesis/war-room?owner=true", {
      method: write ? "PUT" : "GET",
      headers: token
        ? {
            authorization: "Bearer fixture",
            "content-type": "application/json",
          }
        : {},
      body: write
        ? JSON.stringify({
            revision,
            week: 5,
            year: 2029,
            edit: { kind: "pin", id: 12, value: true },
          })
        : undefined,
    });
  for (const method of [GET, PUT]) {
    user = "coach";
    assert.equal((await method(req(false, method === PUT))).status, 403);
    const denied = await method(req(true, method === PUT));
    assert.equal(denied.status, 403);
    assert.match(denied.headers.get("cache-control")!, /no-store/);
    user = "guest";
    assert.equal((await method(req(true, method === PUT))).status, 403);
  }
  assert.equal(privateCalls, 0);
  const desk = () =>
    home(
      new Request("https://fixture.invalid/api/genesis/home?desk=1", {
        headers: { authorization: "Bearer fixture" },
      }),
    ).then((r) => r.json());
  user = "coach";
  assert.equal((await desk()).warRoom, undefined);
  host = "coach";
  assert.equal((await desk()).warRoom, false);
  assert.equal((await GET(req())).status, 403);
  assert.equal((await PUT(req(true, true))).status, 403);
  const history = () =>
    GET(
      new Request("https://fixture.invalid/api/genesis/war-room?class=2028", {
        headers: { authorization: "Bearer fixture" },
      }),
    );
  assert.equal((await history()).status, 403);
  assert.equal(upload, "");
  host = "owner";
  user = "owner";
  assert.equal((await desk()).warRoom, true);
  const ok = await GET(req());
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).rows[0].id, 12);
  assert.match(ok.headers.get("cache-control")!, /private, no-store/);
  assert.ok(
    upload.endsWith(
      "/war-room/" +
        genesisRoom +
        "/1234/owner/2029-scouting/000000000001.json",
    ),
  );
  upload = "";
  assert.equal((await history()).status, 200);
  assert.equal((await PUT(req(true, true, 3))).status, 409);
  assert.equal(upload, "");
  const saved = await PUT(req(true, true));
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).notes.pins, [12]);
  assert.ok(
    upload.endsWith(
      "/war-room/" + genesisRoom + "/1234/owner/2029/000000000001.json",
    ),
  );
});

test("The private owner record is never replaced on a later deployment", async () => {
  let stored: Buffer | undefined;
  let open = false;
  const db = {
    storage: {
      getBucket: async () => ({ data: { public: open } }),
      from: () => ({
        download: async () => ({
          data: stored ? new Blob([new Uint8Array(stored)]) : null,
        }),
        upload: async (
          _key: string,
          content: Buffer,
          options: { upsert: boolean },
        ) => {
          assert.equal(options.upsert, false);
          if (stored) return { error: "exists" };
          stored = content;
          return { error: null };
        },
      }),
    },
  } as unknown as Parameters<typeof bindWarOwner>[0];
  assert.equal(await matchesWarOwner(db, "original"), false);
  await bindWarOwner(db, "original");
  await bindWarOwner(db, "original");
  await assert.rejects(bindWarOwner(db, "next"));
  assert.equal(await matchesWarOwner(db, "next"), false);
  assert.equal(await matchesWarOwner(db, "original"), true);
  open = true;
  assert.equal(await matchesWarOwner(db, "original"), false);
});
