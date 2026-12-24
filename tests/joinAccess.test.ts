import { unrestricted } from "../lib/teamLimits";
import { test } from "node:test";
import assert from "node:assert/strict";
import { genesisRoom } from "../lib/genesisRelease";
import { adminDB } from "../lib/genesisStore";
import { openLedger, createInvite } from "../lib/onboarding";
import { POST } from "../app/api/genesis/onboarding/route";
import {
  GET as readTitles,
  PUT as changeTitles,
} from "../app/api/genesis/pvp/titles/route";
test("onboarding checks membership again for each password reveal and keeps dashboard actions private", async (t) => {
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    GENESIS_RELEASE_MODE: "members",
    GENESIS_ROOM_ID: genesisRoom,
    GENESIS_LEAGUE_ID: "1",
    GENESIS_WEEK_PUBLISH: "enabled",
    DYNASTY_API_KEY: "mock",
    SUPABASE_SERVICE_ROLE_KEY: "mock",
    NEXT_PUBLIC_SUPABASE_URL: "https://mock.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "mock",
    DISCORD_CHANNEL_ID: "mock",
    DISCORD_BOT_TOKEN: "mock",
    DISCORD_PUBLIC_KEY: "test",
    DISCORD_APPLICATION_ID: "111111111111111111",
    CRON_SECRET: "test",
  });
  const files = new Map<string, string>();
  const discord = "123456789012345678",
    token = "a".repeat(64),
    at = new Date().toISOString();
  const room = {
    seasonYear: 2029,
    currentWeek: 5,
    players: [{ id: 1, name: "Sam", team: "Baylor" }],
    coachEvents: [{ action: "add", player: 1, at, to: "Baylor" }],
  };
  let uid = "owner",
    hasClaim = true;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, init?: RequestInit) => {
      const req = new Request(input, init),
        url = new URL(req.url),
        p = url.pathname;
      assert.equal(url.hostname, "mock.invalid");
      if (p === "/auth/v1/user")
        return Response.json({
          id: uid,
          identities: [{ id: discord, user_id: uid, provider: "discord" }],
        });
      if (p === "/rest/v1/discord_links")
        return Response.json([{ discord_user_id: discord }]);
      if (p === "/rest/v1/seasons") {
        const row = {
          id: genesisRoom,
          user_id: "owner",
          season_data: room,
          updated_at: at,
        };
        return Response.json(
          req.headers.get("accept")?.includes("object") ? row : [row],
        );
      }
      if (p === "/rest/v1/season_participants")
        return Response.json(
          hasClaim
            ? [{ user_id: "coach", player_name: "Sam", role: "participant" }]
            : [],
        );
      if (p.startsWith("/storage/v1/bucket/"))
        return Response.json({ public: false });
      if (p.startsWith("/storage/v1/object/list/")) {
        const { prefix } = await req.json();
        return Response.json(
          [...files.keys()]
            .filter((k) => k.startsWith(prefix))
            .sort()
            .reverse()
            .map((k) => ({ name: k.split("/").pop() })),
        );
      }
      if (p.startsWith("/storage/v1/object/")) {
        const k = p.split("genesis-league-desk/")[1];
        if (req.method === "POST") {
          files.set(k, await req.text());
          return Response.json({ Key: k });
        }
        if (files.has(k)) return new Response(files.get(k));
      }
      throw Error("unexpected mock request " + p);
    },
  );
  function request(action: string, extra: object = {}) {
    return new Request("https://mock.invalid/api/genesis/onboarding", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer profile",
      },
      body: JSON.stringify({ action, token, ...extra }),
    });
  }
  const run = (action: string, extra: object = {}) =>
    POST(request(action, extra));
  const db = adminDB(),
    book = await openLedger(db);
  const invite = {
    ...createInvite("owner", 2029, {
      cap: 3.5,
      limits: unrestricted,
      method: "search",
      instructions: "",
      recipient: discord,
    }),
    user: "coach",
    token,
    discord,
    profile: {
      name: "Sam",
      platform: "Xbox",
      dynastyName: "sam",
      tag: "sam",
      discord: "sam",
      zone: "Eastern",
    } as const,
  };
  book.invites.push(invite);
  await book.save();
  const saved = await run("saveGuide", {
    version: 0,
    description: "Hello",
    name: "Test Dynasty",
    password: "testsecret",
    discordUrl: "",
  });
  assert.equal(saved.status, 200);
  assert.equal((await saved.text()).includes("testsecret"), false);
  assert.deepEqual(await (await run("alerts")).json(), { alerts: [] });
  uid = "coach";
  for (const action of ["alerts", "review", "guide", "saveGuide"])
    assert.equal((await run(action)).status, 403);
  assert.equal((await readTitles(request("test"))).status, 403);
  assert.equal((await changeTitles(request("test"))).status, 403);
  hasClaim = false;
  assert.equal((await run("password")).status, 403);
  assert.equal((await run("linkBot")).status, 403);
  hasClaim = true;
  const done = await openLedger(db);
  done.invites[0].joined = {
    team: "Baylor",
    player: 1,
    league: "api",
    stars: 3,
    at,
  };
  await done.save();
  const welcome = await run("view");
  assert.equal(welcome.status, 200);
  const result = await welcome.json();
  assert.equal(result.league, "Test Dynasty");
  assert.equal(result.linked, true);
  assert.equal(JSON.stringify(result).includes("testsecret"), false);
  const reveal = await run("password");
  assert.match(reveal.headers.get("cache-control") || "", /no-store/);
  assert.deepEqual(await reveal.json(), { password: "testsecret" });
  uid = "other";
  assert.equal((await run("password")).ok, false);
  uid = "coach";
  hasClaim = false;
  assert.equal((await run("password")).ok, false);
  hasClaim = true;
  room.players[0].team = "LSU";
  assert.equal((await run("password")).ok, false);
  room.players[0].team = "Baylor";
  uid = "owner";
  const list = await (await run("alerts")).json();
  assert.equal(list.alerts.length, 1);
  assert.equal(list.alerts[0].team, "Baylor");
  assert.equal(JSON.stringify(list).includes(token), false);
  assert.equal((await run("review", { id: invite.id })).status, 200);
  assert.deepEqual(await (await run("alerts")).json(), { alerts: [] });
});
