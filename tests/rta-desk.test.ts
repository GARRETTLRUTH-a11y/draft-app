import test from "node:test";
import assert from "node:assert/strict";
import {
  applyRta,
  activeRequest,
  groups,
  exactWindow,
  localInput,
  timeValue,
  type RtaInput,
} from "../lib/rtaActions";
import { rtaPost } from "../lib/rtaPosts";
import { initial } from "../components/hub/sample";
import { POST } from "../app/api/genesis/rta/route";
import {
  advanceWindowEnd,
  advanceWindowStart,
  formatAdvanceWindow,
  type SeasonData,
} from "../lib/season";
import { genesisRoom } from "../lib/genesisRelease";
import { checkInBoard } from "../lib/commissionerRta";
import type { DiscordMessage } from "../lib/discordMessages";

const owner = { owner: true };
const actor = { owner: false, playerName: initial.players[0].name };
const now = Date.parse("2030-12-20T18:00:00Z");
const play = "2030-12-22T01:15:00.000Z";
const until = "2030-12-22T02:45:00.000Z";
const request: RtaInput = {
  year: initial.seasonYear,
  stage: initial.currentWeek,
  action: "request",
  player: initial.players[0].id,
  team: "Baylor",
  reason: "Late shift @everyone <@123456>",
  time: play,
};

test("Full status combines game and room check-ins without counting vacation, no response or CPU as waiting", () => {
  const room = structuredClone(initial);
  room.cpuTerms = [{ season: room.seasonYear, team: "Houston", from: 1 }];
  room.players[2].onVacation = true;
  room.players[3].noResponse24h = true;
  const groupsForWeek = groups(room, [1, 2, 6]);
  assert.deepEqual(groupsForWeek.ready, ["Baylor", "Missouri"]);
  assert.deepEqual(groupsForWeek.away, ["LSU"]);
  assert.deepEqual(groupsForWeek.silent, ["Tennessee"]);
  assert.deepEqual(groupsForWeek.cpu, ["Houston"]);
  assert.equal(groupsForWeek.waiting.length, 3);
  const post = rtaPost(room, "status", undefined, [1, 2, 6]);
  assert.match(post.embeds[0].title!, /3 left/);
  assert.match(post.embeds[0].fields![0].value, /Illinois.*extension pending/);
  assert.equal(post.components![0].components.length, 3);
  assert.match(rtaPost(room, "status").embeds[0].description!, /RTA only/);
  assert.equal(post.enforce_nonce, true);
  assert.deepEqual(post.allowed_mentions.parse, []);
});
test("Extensions are personal, week-bound and approval sets a precise deadline, preserving tickets", () => {
  const room = structuredClone(initial);
  for (const patch of [
    { player: 4 },
    { team: "Tennessee" },
    { stage: 4 },
    { time: "expired" },
    { time: new Date(now).toISOString() },
    { reason: "   " },
    { action: "grant" as const },
  ])
    assert.throws(() => applyRta(room, { ...request, ...patch }, actor, now));
  const res = applyRta(room, request, actor, now);
  const r = res.request!;
  assert.equal(r.requestedUntilDate, "2030-12-21");
  assert.equal(r.expectedPlayAt, play);
  assert.equal(res.next?.advanceWindow, room.advanceWindow);
  assert.throws(() => applyRta(res.next!, request, actor, now));
  const post = rtaPost(res.next!, "request", r);
  assert.doesNotMatch(JSON.stringify(post), /@everyone|<@123456>/);
  const approve: RtaInput = {
    ...request,
    action: "grant",
    id: r.id,
    time: until,
  };
  const granted = applyRta(res.next!, approve, owner, now).next!;
  assert.equal(activeRequest(granted, request.player!)!.status, "granted");
  assert.equal(granted.genesisPicks, room.genesisPicks);
  assert.equal(advanceWindowStart(granted.advanceWindow)?.toISOString(), until);
  assert.equal(advanceWindowEnd(granted.advanceWindow)?.toISOString(), until);
  assert.match(formatAdvanceWindow(granted.advanceWindow), /9:45 PM EST/);
  assert.equal(timeValue(localInput(Date.parse(until))), until);
  assert.equal(
    checkInBoard(granted, "current").room.advanceWindow?.exactAt,
    until,
  );
  assert.throws(() => applyRta(granted, approve, owner, now));
  assert.throws(() =>
    applyRta(
      res.next!,
      { ...approve, time: "2030-12-21T16:30:00.000Z" },
      owner,
      now,
    ),
  );
  const deny = applyRta(res.next!, { ...approve, action: "deny" }, owner, now);
  assert.equal(deny.next!.advanceWindow, room.advanceWindow);
  assert.match(
    rtaPost(deny.next!, "deny", deny.request).embeds[0].description!,
    /unchanged/,
  );
  assert.equal(
    activeRequest(applyRta(deny.next!, request, actor, now).next!, 1)?.status,
    "pending",
  );
  assert.throws(
    () =>
      applyRta(
        {
          ...res.next!,
          advanceWindow: { date: "2030-12-21", startHour: 21, endHour: 22 },
        },
        approve,
        owner,
        now,
      ),
    /later advance/,
  );
  const legacy = applyRta(room, { ...approve, id: "demo" }, owner, now);
  assert.equal(legacy.request?.grantedUntil, until);
  assert.equal(exactWindow("2030-07-22T03:20:00.000Z").date, "2030-07-21");
});
test("Authenticated RTA requests, reviews, retry, repost and offline consent use the saved record", async (t) => {
  const original = { ...process.env };
  t.after(() => {
    for (const k in process.env) if (!(k in original)) delete process.env[k];
    Object.assign(process.env, original);
  });
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    GENESIS_RELEASE_MODE: "members",
    GENESIS_ROOM_ID: genesisRoom,
    GENESIS_LEAGUE_ID: "999",
    GENESIS_WEEK_PUBLISH: "enabled",
    DYNASTY_API_KEY: "mock",
    NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "mock",
    SUPABASE_SERVICE_ROLE_KEY: "mock",
    DISCORD_CHANNEL_ID: "fixture",
    DISCORD_BOT_TOKEN: "mock",
    DISCORD_APPLICATION_ID: "mock",
    DISCORD_PUBLIC_KEY: "mock",
    CRON_SECRET: "mock",
  });
  const posts: DiscordMessage[] = [];
  let user = "player",
    version = new Date().toISOString(),
    room: SeasonData = structuredClone(initial),
    fail = false,
    collision = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init),
        url = new URL(req.url);
      if (url.host === "fixture.invalid") {
        if (url.pathname === "/auth/v1/user")
          return Response.json({ id: user, is_anonymous: false });
        if (url.pathname.endsWith("season_participants"))
          return Response.json([
            { user_id: user, player_name: actor.playerName },
          ]);
        if (url.pathname.endsWith("seasons")) {
          if (req.method === "PATCH") {
            if (
              collision ||
              url.searchParams.get("updated_at") !== "eq." + version
            )
              return Response.json([]);
            const patch = await req.json();
            version = patch.updated_at;
            room = patch.season_data;
            return Response.json([{ updated_at: version }]);
          }
          return Response.json([
            {
              id: genesisRoom,
              user_id: "owner",
              updated_at: version,
              season_data: room,
            },
          ]);
        }
      }
      if (
        url.href === "https://discord.com/api/v10/channels/fixture/messages"
      ) {
        const data = await req.json();
        posts.push(data);
        return new Response("{}", { status: fail ? 503 : 200 });
      }
      return new Response(null, { status: 503 });
    },
  );
  const send = (i: Partial<RtaInput>) =>
    POST(
      new Request("https://fixture.invalid/api/genesis/rta", {
        method: "POST",
        headers: { Authorization: "Bearer fixture" },
        body: JSON.stringify({ ...request, version, ...i }),
      }),
    );
  assert.equal((await send({ action: "status" })).status, 403);
  collision = true;
  assert.equal((await send({})).status, 409);
  assert.equal(posts.length, 0);
  collision = false;
  assert.equal((await send({})).status, 200);
  assert.equal((await send({})).status, 400);
  assert.equal(posts.length, 1);
  const id = activeRequest(room, 1)!.id;
  assert.equal((await send({ action: "grant", id, time: until })).status, 403);
  user = "owner";
  assert.equal(
    (await send({ action: "grant", id, time: until, version: "old" })).status,
    409,
  );
  fail = true;
  const result = await (
    await send({ action: "grant", id, time: until })
  ).json();
  assert.ok(result.saved && !result.posted);
  assert.equal(room.advanceWindow?.exactAt, until);
  fail = false;
  const saved = version;
  assert.equal((await send({ action: "resend", id })).status, 200);
  assert.equal(posts[1].nonce, posts[2].nonce);
  assert.match(
    posts[2].embeds[0].description!,
    new RegExp(String(Date.parse(until) / 1000)),
  );
  assert.equal((await send({ action: "repost" })).status, 200);
  assert.match(posts[3].content!, /Planned advance/);
  assert.deepEqual(posts[3].embeds, []);
  assert.equal(version, saved);
  assert.equal((await send({ action: "status" })).status, 422);
  assert.equal(posts.length, 4);
  assert.equal((await send({ action: "status", roomOnly: true })).status, 200);
  assert.match(posts[4].embeds[0].description!, /RTA only/);
  assert.equal((await send({ action: "change", time: play })).status, 200);
  assert.match(posts[5].content!, /Updated advance/);
  assert.deepEqual(posts[5].embeds, []);
  assert.equal(room.advanceWindow?.exactAt, play);
  assert.deepEqual(
    room.genesisPicks,
    JSON.parse(JSON.stringify(initial.genesisPicks)),
  );
});

import { easternRange, type AdvancePlan } from "../lib/advancePlan";
test("Commissioner can change the active week to an Eastern range, instant or message", () => {
  const change = (plan: AdvancePlan, who: { owner: boolean } = owner) =>
    applyRta(
      initial,
      {
        action: "change",
        plan,
        year: initial.seasonYear,
        stage: initial.currentWeek,
      },
      who,
      now,
    ).next!;
  const plan = easternRange("2030-12-24", "19:00", "22:00");
  const room = change(plan);
  assert.equal(room.advanceWindow?.startsAt, "2030-12-25T00:00:00.000Z");
  assert.equal(room.advanceWindow?.exactAt, "2030-12-25T03:00:00.000Z");
  for (const action of ["change", "repost"] as const) {
    const post = rtaPost(room, action);
    for (const instant of [plan.startAt!, plan.endAt!])
      assert.ok(
        post.content?.includes("<t:" + Date.parse(instant) / 1000 + ":F>"),
      );
  }
  const summer = change(easternRange("2031-07-21", "19:00", "22:00"));
  assert.equal(summer.advanceWindow?.startsAt, "2031-07-21T23:00:00.000Z");
  assert.equal(summer.advanceWindow?.exactAt, "2031-07-22T02:00:00.000Z");
  assert.equal(change({ startAt: play }).advanceWindow?.exactAt, play);
  assert.equal(
    change({ deadline: "After the last PvP" }).advanceWindow?.customText,
    "After the last PvP",
  );
  assert.throws(() => change(plan, actor), /Commissioner/);
  for (const invalid of [
    { deadline: "Not set" },
    { ...plan, deadline: "Tomorrow" },
    easternRange("2031-03-09", "02:30", "03:30"),
    easternRange("2030-12-24", "22:00", "19:00"),
    easternRange("2030-12-24", "19:00", ""),
  ])
    assert.throws(() => change(invalid));
});
