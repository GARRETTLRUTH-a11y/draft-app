import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { createRequire } from "node:module";
import { receiptTarget, finishReceipt } from "../lib/discordReceipt";
import { POST } from "../app/api/discord/interactions/route";
import { genesisRoom } from "../lib/genesisRelease";

const app = "123456789012345678";
const token = "test-only";
const target =
  "https://discord.com/api/v10/webhooks/" +
  app +
  "/" +
  token +
  "/messages/@original";
const now = () => String(Math.floor(Date.now() / 1000));

test("Private reply retries the edit without rerunning a save or losing link components", async () => {
  let saves = 0,
    edits = 0;
  const components = [{ type: 1, components: [{ custom_id: "link_account" }] }];
  await finishReceipt(
    "check-in",
    target,
    async () => {
      saves++;
      return Response.json({
        type: 4,
        data: { flags: 64, content: "Connect Discord", components },
      });
    },
    async (url, init) => {
      assert.equal(url, target);
      assert.equal(init?.method, "PATCH");
      assert.deepEqual(JSON.parse(String(init.body)), {
        content: "Connect Discord",
        components,
        allowed_mentions: { parse: [] },
      });
      return new Response("", {
        status: ++edits === 1 ? 429 : 200,
        headers: { "retry-after": "0.01" },
      });
    },
  );
  assert.equal(saves, 1);
  assert.equal(edits, 2);
});
test("Receipt delivery rejects expired or malformed interaction targets", () => {
  const i = { type: 2, application_id: app, token };
  assert.equal(receiptTarget(i, "1"), null);
  assert.equal(receiptTarget({ ...i, token: "../other" }, now()), null);
  assert.equal(receiptTarget({ ...i, application_id: "test" }, now()), null);
});

test("Signed Discord check-ins, scores and wagers acknowledge privately before I/O, preserve forms and report actual saves", async (t) => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env = {
    ...env,
    DISCORD_APPLICATION_ID: app,
    DISCORD_PUBLIC_KEY: publicKey
      .export({ format: "der", type: "spki" })
      .subarray(-32)
      .toString("hex"),
    DISCORD_BOT_TOKEN: "test",
    NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "test",
    GENESIS_RELEASE_MODE: "members",
    GENESIS_ROOM_ID: genesisRoom,
    GENESIS_LEAGUE_ID: "1",
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test",
    DYNASTY_API_KEY: "test",
    CRON_SECRET: "test",
    DISCORD_CHANNEL_ID: "test",
  };
  const pending: (() => Promise<void>)[] = [];
  const next = createRequire(import.meta.url)("next/server");
  t.mock.method(next, "after", (task: () => Promise<void>) =>
    pending.push(task),
  );
  const game = {
    id: "match",
    threadId: "game",
    threadName: "Week 4",
    stage: "Week 4",
    createdAt: "2026-12-20T00:00:00Z",
    seasonYear: 2029,
    status: "locked",
    awayTeam: "Duke",
    homeTeam: "Baylor",
    awayLine: 3,
    picks: {},
    displayLine: "Baylor -3",
    starterMessageId: "starter",
    pickSummaryMessageId: "summary",
  };
  const seasonId = genesisRoom;
  let room = {
    id: seasonId,
    user_id: "host",
    updated_at: "2026-12-24T12:00:00Z",
    season_data: {
      players: [{ name: "Example", id: 1, team: "Duke" }],
      seasonYear: 2029,
      currentWeek: 5,
      readyPlayerIdsByWeek: { 5: [] as number[] },
      extensionRequests: [],
      discordTeamRoleIds: { Duke: "away", Baylor: "home" },
      genesisPicks: {
        matchups: [game],
        leaderboardChannelId: "board",
        leaderboardMessageId: "first",
        bankrollLeaderboardMessageId: "second",
      },
    },
  };
  let conflict = false,
    linked = true;
  const receipts: { content: string; components?: unknown[] }[] = [];
  const calls: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const u = new URL(req.url);
      if (req.url === target) {
        const data = await req.json();
        calls.push("receipt");
        assert.equal(req.method, "PATCH");
        receipts.push(data);
        return Response.json({});
      }
      if (u.hostname === "discord.com") {
        calls.push("discord " + req.method + " " + u.pathname);
        if (u.pathname.endsWith("1393365326145523742"))
          return Response.json({
            id: "1393365326145523742",
            guild_id: "123456789012345679",
          });
        return Response.json({ id: "board" });
      }
      assert.equal(u.hostname, "database.invalid");
      const table = u.pathname.split("/").at(-1);
      calls.push(req.method + " " + table);
      if (req.method === "PATCH") {
        if (conflict) return Response.json([]);
        const patch = await req.json();
        if (u.searchParams.has("updated_at"))
          assert.equal(
            u.searchParams.get("updated_at"),
            "eq." + room.updated_at,
          );
        room = { ...room, ...patch };
        return Response.json([{ id: seasonId, updated_at: room.updated_at }]);
      }
      const rows =
        table === "discord_links"
          ? linked
            ? [{ user_id: "actor", discord_user_id: "commissioner" }]
            : []
          : table === "season_participants"
            ? [{ season_id: seasonId, player_name: "Example" }]
            : [room];
      return Response.json(rows);
    },
  );
  const submit = async (
    type: number,
    data: object,
    role = "away",
    valid = true,
  ) => {
    const raw = JSON.stringify({
      type,
      application_id: app,
      token,
      channel_id: room.season_data.genesisPicks.matchups[0].threadId,
      guild_id: "123456789012345679",
      member: { user: { id: "coach" }, roles: [role] },
      data,
    });
    const ts = now();
    const signature = sign(null, Buffer.from(ts + raw), privateKey).toString(
      "hex",
    );
    return POST(
      new Request("https://example.invalid/api/discord/interactions", {
        method: "POST",
        headers: {
          "x-signature-ed25519": valid ? signature : "bad",
          "x-signature-timestamp": ts,
        },
        body: raw,
      }),
    );
  };
  const run = async (type: number, data: object, role = "away") => {
    calls.length = 0;
    const count = receipts.length;
    const ack = await submit(type, data, role);
    assert.deepEqual(await ack.json(), { type: 5, data: { flags: 64 } });
    assert.deepEqual(calls, []);
    assert.equal(pending.length, 1);
    await pending.shift()!();
    assert.equal(receipts.length, count + 1);
    while (pending.length) await pending.shift()!();
    return receipts.at(-1)!;
  };
  assert.equal((await submit(2, { name: "rta" }, "away", false)).status, 401);
  assert.equal(pending.length, 0);
  assert.equal((await (await submit(1, {})).json()).type, 1);
  conflict = true;
  assert.match((await run(2, { name: "rta" })).content, /save your check-in/);
  assert.deepEqual(room.season_data.readyPlayerIdsByWeek[5], []);
  conflict = false;
  assert.match((await run(2, { name: "rta" })).content, /ready to advance/);
  assert.deepEqual(room.season_data.readyPlayerIdsByWeek[5], [1]);
  assert.match(
    (await run(3, { custom_id: "ready:" + seasonId })).content,
    /already marked ready/,
  );
  assert.ok(!calls.includes("PATCH seasons"));
  linked = false;
  assert.ok((await run(2, { name: "rta" })).components?.length);
  linked = true;
  for (const [type, data] of [
    [2, { name: "final" }],
    [3, { custom_id: "genesis_final_score:" + seasonId + ":match" }],
  ] as const) {
    const modal = await (await submit(type, data)).json();
    assert.equal(modal.type, 9);
    assert.equal(
      modal.data.custom_id,
      "genesis_final_score_modal:" + seasonId + ":match",
    );
    assert.equal(pending.length, 0);
  }
  const score = (home = "21") => ({
    custom_id: "genesis_final_score_modal:" + seasonId + ":match",
    components: [
      {
        components: [
          { custom_id: "away_score", value: "28" },
          { custom_id: "home_score", value: home },
        ],
      },
    ],
  });
  assert.match((await run(5, score("28"))).content, /tie/);
  assert.deepEqual(calls, ["receipt"]);
  assert.match((await run(5, score(), "another")).content, /Only one/);
  assert.ok(!calls.includes("PATCH seasons"));
  conflict = true;
  assert.match((await run(5, score())).content, /Couldn't confirm/);
  assert.ok(!calls.some((c) => c.startsWith("discord ")));
  conflict = false;
  assert.match((await run(5, score())).content, /Final saved/);
  assert.equal(room.season_data.genesisPicks.matchups[0].status, "settled");
  assert.ok(calls.indexOf("PATCH seasons") < calls.indexOf("receipt"));
  assert.ok(calls.includes("discord POST /api/v10/channels/game/messages"));
  assert.match((await run(5, score())).content, /Already saved/);
  assert.ok(
    !calls.includes("PATCH seasons") &&
      !calls.some((c) => c.startsWith("discord ")),
  );
  assert.match((await run(5, score("24"))).content, /Final corrected/);
  assert.deepEqual(room.season_data.readyPlayerIdsByWeek[5], [1]);

  // Opening the form needs a modal response. Only submitting it can be deferred.
  const open = {
    ...game,
    id: "wager",
    status: "open",
    threadId: "155500000000000001",
    pickSummaryMessageId: "155500000000000002",
  };
  room.season_data.genesisPicks.matchups = [open];
  linked = false;
  const button = { custom_id: `genesis_pick:${seasonId}:wager:home` };
  const form = await (await submit(3, button, "other")).json();
  assert.equal(form.type, 9);
  assert.equal(pending.length, 0);
  const wager = (value: string) => ({
    custom_id: form.data.custom_id,
    components: [
      {
        components: [
          { custom_id: form.data.components[0].components[0].custom_id, value },
        ],
      },
    ],
  });
  assert.match((await run(5, wager("0"), "other")).content, /whole-dollar/);
  assert.deepEqual(calls, ["receipt"]);
  const locked = await run(5, wager("100"), "other");
  assert.match(locked.content, /Pick locked.*Baylor -3.*\$100/);
  assert.ok(calls.includes("PATCH seasons"));
  assert.ok(calls.indexOf("PATCH seasons") < calls.indexOf("receipt"));
  assert.ok(
    calls.includes(
      `discord PATCH /api/v10/channels/${open.threadId}/messages/${open.pickSummaryMessageId}`,
    ),
  );
  const picks = Object.values(room.season_data.genesisPicks.matchups[0].picks);
  assert.equal(picks.length, 1);
  assert.match((await run(5, wager("100"), "other")).content, /already locked/);
  assert.ok(!calls.includes("PATCH seasons"));
});
