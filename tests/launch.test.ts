import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";
import { GET, PUT } from "../app/api/genesis/launch/route";
import { releaseIssues, genesisRoom } from "../lib/genesisRelease";
import { approveSelected, launchRoster, checkBot } from "../lib/launchRoster";
import { inspectCopy, checksum } from "../lib/launchBackup";
import { createSeasonDataFromDraft } from "../lib/season";
import { blank } from "../lib/roomPreview";
import { assigned, manage, identity } from "../lib/coachAccess";
import { destination } from "../lib/previewLogin";
import { GENESIS_ROLE_ID } from "../lib/discordPvpThreads";

const draft = {
  drafters: [
    { id: 1, name: "A" },
    { id: 2, name: "B" },
    { id: 3, name: "C" },
  ],
  picks: ["LSU", "SMU", "Baylor"].map((name, i) => ({
    item: { name },
    drafter: "ABC"[i],
  })),
};
const room = createSeasonDataFromDraft("Genesis", "original", draft);
const ids = ["123456789012345670", "123456789012345671", "123456789012345672"];
room.discordTeamRoleIds = { LSU: ids[0], SMU: ids[1] };
const links = [
  {
    player: 1,
    code: identity("room", "a", ids[0]).code,
    discord: true,
    source: "Bot link" as const,
  },
  {
    player: 2,
    code: identity("room", "b").code,
    discord: false,
    source: "Season only" as const,
  },
  {
    player: 3,
    code: identity("room", "c", ids[2]).code,
    discord: true,
    source: "Discord sign-in" as const,
  },
];
const state = {
  ...blank(room.seasonYear, room.currentWeek),
  previewRoles: { Baylor: ids[2] },
};

test("Original and preview roles, website identities, bot links and access remain separate", () => {
  const { rows, revision } = launchRoster(
    room,
    state,
    links,
    { endpoint: true, roles: new Set(ids) },
    "etag",
  );
  assert.equal(rows[1].mapping, "Original room");
  assert.equal(rows[1].linked, false);
  assert.equal(rows[2].mapping, "Preview only");
  assert.equal(rows[2].source, "Discord sign-in");
  assert.equal(rows[0].approved, false);
  const next = approveSelected(room, state, links, "etag", revision, [1, 3]);
  assert.equal(assigned(room, next, links[0].code)?.team, "LSU");
  assert.equal(assigned(room, next, links[1].code), undefined);
  assert.equal(state.access, undefined);
  assert.throws(() =>
    approveSelected(room, state, links, "etag", revision, [1, 2]),
  );
  assert.throws(() =>
    approveSelected(room, state, links, "etag", revision, [1, 1]),
  );
  assert.throws(() =>
    approveSelected(room, state, links, "new", revision, [1]),
  );
  assert.throws(() =>
    approveSelected(
      room,
      state,
      links.map((l) => ({ ...l, code: "F".repeat(20) })),
      "etag",
      revision,
      [1],
    ),
  );
  assert.throws(() =>
    approveSelected(
      room,
      { ...state, showStaged: true },
      links,
      "etag",
      revision,
      [1],
    ),
  );
});
test("Existing assignments and ambiguous account matches cannot be silently replaced", () => {
  const prev = manage(room, state, 1, "F".repeat(20));
  const current = launchRoster(room, prev, links, null, null);
  assert.equal(current.rows[0].access, "Review grant");
  assert.throws(() =>
    approveSelected(room, prev, links, null, current.revision, [1]),
  );
  const dup = links.map((l) => ({ ...l, code: links[0].code }));
  assert.equal(
    launchRoster(room, state, dup, null, null).rows.filter((r) => r.eligible)
      .length,
    0,
  );
  const noRole = launchRoster(
    room,
    state,
    links,
    { endpoint: true, roles: new Set() },
    null,
  );
  assert.equal(noRole.rows[0].mapping, "Role absent");
});
test("Backup rehearsal verifies bytes, room owner, scope, raw draft, check-ins and account boundaries", () => {
  const scope = { id: "original", owner: "host", league: 14 };
  const copy = {
    schema: 1,
    ...scope,
    room,
    draft,
    participants: [{ user_id: "a" }],
    links: [{ user_id: "a", discord_user_id: ids[0] }],
  };
  const body = JSON.stringify(copy);
  const summary = inspectCopy(body, checksum(body), scope);
  assert.equal(summary.draftPicks, 3);
  assert.equal(summary.botLinks, 1);
  assert(!JSON.stringify(summary).includes(ids[0]));
  assert.throws(() => inspectCopy(body + " ", checksum(body), scope));
  assert.throws(() =>
    inspectCopy(body, checksum(body), { ...scope, owner: "other" }),
  );
  assert.throws(() =>
    inspectCopy(body, checksum(body), { ...scope, id: "elsewhere" }),
  );
  const extra = JSON.stringify({ ...copy, links: [{ user_id: "outsider" }] });
  assert.throws(() => inspectCopy(extra, checksum(extra), scope));
});
const environment = {
  VERCEL_ENV: "production",
  VERCEL_GIT_COMMIT_REF: "main",
  GENESIS_RELEASE_MODE: "members",
  GENESIS_ROOM_ID: genesisRoom,
  GENESIS_LEAGUE_ID: "731",
  DISCORD_APPLICATION_ID: ids[2],
  DISCORD_BOT_TOKEN: "fixture",
  DISCORD_CHANNEL_ID: ids[0],
  DISCORD_PUBLIC_KEY: "verify",
  NEXT_PUBLIC_SUPABASE_URL: "https://example.test",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "fixture",
  DYNASTY_API_KEY: "fixture",
  CRON_SECRET: "cron",
};
test("Future release requires main, the expected room, explicit activation and separate credentials", () => {
  assert.deepEqual(releaseIssues(environment), []);
  for (const patch of [
    { GENESIS_RELEASE_MODE: "" },
    { VERCEL_ENV: "preview" },
    { VERCEL_GIT_COMMIT_REF: "preview/genesis-dynasty-sync" },
    { GENESIS_ROOM_ID: "wrong" },
    { GENESIS_TEST_DISCORD_BOT_TOKEN: "test" },
    { DISCORD_APPLICATION_ID: "1584391599729934378" },
    { DYNASTY_API_KEY: "" },
  ])
    assert(releaseIssues({ ...environment, ...patch }).length);
});
test("Bot check uses only metadata GETs, validates the endpoint and never contacts the testing guild", async () => {
  const calls: string[] = [];
  const request: typeof fetch = async (input, init) => {
    const path = String(input);
    assert.equal(init?.method, "GET");
    assert.equal(init.redirect, "error");
    assert(!path.includes("/messages"));
    calls.push(path);
    return Response.json(
      path.endsWith("@me")
        ? {
            id: ids[2],
            verify_key: "verify",
            interactions_endpoint_url:
              "https://cfb-draft.vercel.app/api/discord/interactions",
          }
        : path.endsWith("/roles")
          ? [{ id: GENESIS_ROLE_ID }]
          : { guild_id: ids[1] },
    );
  };
  const env = { ...process.env, ...environment };
  assert.equal((await checkBot(env, request))?.endpoint, true);
  assert.equal(calls.length, 4);
  assert.equal(
    await checkBot(
      { ...env, GENESIS_TEST_DISCORD_BOT_TOKEN: "fixture" },
      request,
    ),
    null,
  );
  assert.equal(calls.length, 4);
});
test("Launch tools require the exact preview branch, owner login and approved HTTP methods", async () => {
  const env = { ...process.env };
  try {
    const url = "https://example.test/api/genesis/launch";
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_GIT_COMMIT_REF = "preview/genesis-dynasty-sync";
    assert.equal((await GET(new Request(url))).status, 401);
    assert.equal((await PUT(new Request(url, { method: "PUT" }))).status, 401);
    assert.equal(proxy(new NextRequest(url, { method: "POST" })).status, 403);
    assert.equal(proxy(new NextRequest(url, { method: "PUT" })).status, 200);
    assert.equal(
      proxy(
        new NextRequest("https://example.test/api/discord/interactions", {
          method: "POST",
        }),
      ).status,
      403,
    );
    assert.equal(destination("/commissioner/launch"), "/commissioner/launch");
    assert.equal(destination("/commissioner/launch/../login"), "/coach");
    process.env.VERCEL_GIT_COMMIT_REF = "other";
    assert.equal((await GET(new Request(url))).status, 404);
    Object.assign(process.env, environment);
    assert.equal((await PUT(new Request(url, { method: "PUT" }))).status, 404);
  } finally {
    process.env = env;
  }
});

import { memberRosterChecks } from "../lib/launchRoster";
import { GET as home } from "../app/api/genesis/home/route";
import { PUT as weekly } from "../app/api/genesis/week/route";
test("Member release separates roster verification from bot permissions and rejects collisions", () => {
  const verified = launchRoster(
    {
      ...room,
      discordTeamRoleIds: { ...room.discordTeamRoleIds, Baylor: ids[2] },
    },
    state,
    links,
    { endpoint: true, roles: new Set(ids) },
    null,
  );
  assert.deepEqual(memberRosterChecks(verified.rows), {
    invalid: false,
    direct: 1,
    needsLink: ["SMU", "Baylor"],
  });
  for (const source of ["Check account", "Check participant"] as const) {
    assert.equal(
      memberRosterChecks(
        verified.rows.map((r) => (r.player === 2 ? { ...r, source } : r)),
      ).invalid,
      true,
    );
  }
  assert.ok(
    memberRosterChecks(verified.rows.map((r) => ({ ...r, linked: false })))
      .invalid,
  );
  assert.ok(memberRosterChecks([...verified.rows, verified.rows[0]]).invalid);
  assert.ok(
    memberRosterChecks(
      launchRoster(
        room,
        state,
        links,
        { endpoint: true, roles: new Set(ids) },
        null,
      ).rows,
    ).invalid,
  );
});
test("Only the existing owner can open week tools. Members cannot approve, and nonmembers receive no room", async () => {
  const env = process.env,
    fetcher = globalThis.fetch;
  const user = "10000000-0000-4000-8000-000000000000";
  let role = "guest";
  try {
    process.env = {
      NODE_ENV: "test",
      ...environment,
      GENESIS_WEEK_PUBLISH: "enabled",
    };
    globalThis.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : String(input))
        .pathname;
      assert.equal(init?.method ?? "GET", "GET");
      if (path === "/auth/v1/user")
        return Response.json({ id: user, is_anonymous: false });
      if (path === "/rest/v1/seasons")
        return Response.json([
          { id: genesisRoom, user_id: role === "owner" ? user : "different" },
        ]);
      if (path === "/rest/v1/season_participants")
        return Response.json(role === "member" ? [{ user_id: user }] : []);
      throw Error("Unexpected request");
    };
    const req = () =>
      new Request("https://example.test/api/genesis/home", {
        headers: { authorization: "Bearer test" },
      });
    assert.equal((await home(req())).status, 404);
    role = "member";
    assert.deepEqual(await (await home(req())).json(), {
      id: genesisRoom,
      commissioner: false,
    });
    const r = await weekly(
      new Request("https://example.test/api/genesis/week", {
        method: "PUT",
        headers: {
          authorization: "Bearer test",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "approve" }),
      }),
    );
    assert.equal(r.status, 403);
    role = "owner";
    assert.deepEqual(await (await home(req())).json(), {
      id: genesisRoom,
      commissioner: true,
    });
    delete process.env.GENESIS_WEEK_PUBLISH;
    assert.deepEqual(await (await home(req())).json(), {
      id: genesisRoom,
      commissioner: false,
    });
  } finally {
    globalThis.fetch = fetcher;
    process.env = env;
  }
});

import { rosterLinkStatus } from "../lib/coachAccess";
test("The full account audit distinguishes website claims, Discord OAuth and bot pairing without returning IDs", () => {
  assert.deepEqual(rosterLinkStatus(room, links), [
    { team: "Baylor", coach: "C", source: "Discord sign-in" },
    { team: "LSU", coach: "A", source: "Bot link" },
    { team: "SMU", coach: "B", source: "Season only" },
  ]);
  assert.equal(
    rosterLinkStatus(room, links.slice(1))[1].source,
    "Check website claim",
  );
});

test("Old league links use the saved Genesis origin without moving Discord or auth callbacks", (t) => {
  const env = process.env;
  process.env = {
    ...env,
    VERCEL_ENV: "production",
    GENESIS_RELEASE_MODE: "members",
  };
  t.after(() => {
    process.env = env;
  });
  const go = (path: string) =>
    proxy(
      new NextRequest("https://cfb-draft.vercel.app" + path, {
        headers: { accept: "text/html" },
      }),
    ).headers.get("location");
  assert.equal(
    go("/commissioner?leagueSection=rta"),
    "https://genesiscfb.vercel.app/commissioner?leagueSection=rta",
  );
  for (const path of [
    "/api/discord/interactions",
    "/login/callback",
    "/link-discord",
    "/?code=example",
  ])
    assert.equal(go(path), null);
});
