import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { initial } from "../components/hub/sample";
import {
  applyWager,
  revision,
  wagerClosed,
  type WagerInput,
} from "../lib/weeklyWager";
import { genesisAvailableBankroll } from "../lib/pickLedger";
import { createClient } from "@supabase/supabase-js";
import { commitWager, syncWager } from "../lib/wagerStore";
import { genesisRoom } from "../lib/genesisRelease";
import { PVP_PARENT_CHANNEL_ID } from "../lib/discordPvpThreads";
import { POST as website } from "../app/api/genesis/picks/route";
import { POST as discord } from "../app/api/discord/interactions/route";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import type { SeasonData } from "../lib/season";

const user = "123456789012345678",
  thread = "123456789012345679",
  summary = "123456789012345680";
const coach = {
  discordUserId: user,
  discordUsername: "Coach A",
  team: "Baylor",
  playerName: initial.players[0].name,
};
function fixture() {
  const room = structuredClone(initial);
  const m = room.genesisPicks!.matchups[1];
  m.threadId = thread;
  room.discordTeamRoleIds = { LSU: "1", Tennessee: "2", Baylor: "3" };
  return { room, m };
}
const input: WagerInput = {
  matchupId: fixture().m.id,
  side: "away",
  wager: 400,
  revision: null,
  awayLine: -3.5,
};
test("The first confirmed side and stake are final even with a valid revision", () => {
  const { room } = fixture();
  const first = applyWager(room, coach, input);
  assert.ok(first.data);
  const other = applyWager(first.data, coach, {
    ...input,
    matchupId: room.genesisPicks!.matchups[2].id,
    awayLine: 2.5,
    wager: 100,
  });
  assert.ok(other.data);
  const edit: WagerInput = {
    ...input,
    side: "home",
    revision: revision(first.pick),
  };
  for (const attempt of [
    input,
    edit,
    { ...edit, side: input.side, wager: 150 },
    { ...edit, wager: 150 },
  ]) {
    assert.match(
      applyWager(other.data, coach, attempt).error ?? "",
      /already locked/,
    );
  }
  assert.equal(genesisAvailableBankroll(other.data, user), 0);
  assert.deepEqual(
    other.data.genesisPicks!.matchups[1].picks[user],
    first.pick,
  );
  assert.ok(applyWager(room, coach, edit).error);
});
test("Reject own games, stale price, invalid balances, old weeks and closed or final games", () => {
  const { room, m } = fixture();
  for (const wager of [0, -1, 0.5, 501, NaN, Infinity])
    assert.ok(applyWager(room, coach, { ...input, wager }).error);
  for (const team of ["LSU", "Tennessee"])
    assert.ok(
      applyWager(room, { ...coach, team, playerName: undefined }, input).error,
    );
  assert.ok(applyWager(room, coach, { ...input, awayLine: -4 }).error);
  assert.ok(applyWager({ ...room, currentWeek: 10 }, coach, input).error);
  assert.ok(
    wagerClosed(room, m, Date.now(), [
      { away: "Tennessee", home: "LSU", final: "0–7" },
    ]),
  );
  for (const status of ["locked", "voided", "settled"] as const)
    assert.ok(wagerClosed(room, { ...m, status }));
  m.scheduledKickoffAt = new Date(5000).toISOString();
  assert.ok(!wagerClosed(room, m, 4999));
  assert.ok(wagerClosed(room, m, 5000));
  m.autoLockAtKickoff = false;
  assert.ok(!wagerClosed(room, m, 5000));
  m.lockedAt = m.scheduledKickoffAt;
  assert.ok(wagerClosed(room, m, 5000));
});
test("Signed Discord modal and website share one ticket, bankroll and public summary", async (t) => {
  const env = { ...process.env };
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    GENESIS_RELEASE_MODE: "members",
    GENESIS_ROOM_ID: genesisRoom,
    GENESIS_LEAGUE_ID: "99",
    DYNASTY_API_KEY: "fixture",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture",
    DISCORD_CHANNEL_ID: "fixture",
    DISCORD_BOT_TOKEN: "fixture",
    DISCORD_APPLICATION_ID: "fixture",
    CRON_SECRET: "fixture",
    DISCORD_PUBLIC_KEY: publicKey
      .export({ format: "der", type: "spki" })
      .subarray(-32)
      .toString("hex"),
  });
  t.after(() => {
    for (const k of Object.keys(process.env))
      if (!(k in env)) delete process.env[k];
    Object.assign(process.env, env);
  });
  const tasks: Array<() => Promise<void>> = [];
  t.mock.method(workAsyncStorage, "getStore", () => ({
    afterContext: { after: (fn: () => Promise<void>) => tasks.push(fn) },
  }));
  const { room, m } = fixture();
  let row: { season_data: SeasonData; updated_at: string } = {
    season_data: room,
    updated_at: new Date().toISOString(),
  };
  let failOnce = false,
    watching = false;
  let posts = 0,
    patches = 0,
    content = "",
    collision = true,
    linked = true,
    participant = true;
  let journalEntries=0;
  const unknown: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (request: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(request, init);
      const url = new URL(req.url);
      if (url.host === "fixture.invalid") {
        if (url.pathname === "/storage/v1/object/list/genesis-league-desk"&&req.method==="POST")return Response.json([]);
        if (/^\/storage\/v1\/object\/genesis-league-desk\/journal-20\d{2}\/000000000001.json$/.test(url.pathname)&&req.method==="POST"){
          const log=await req.json()
          assert.match(log[0].title,/ruling replay/)
          journalEntries++
          return Response.json({Key:url.pathname})
        }
        if (url.pathname === "/auth/v1/user")
          return Response.json({ id: "person", is_anonymous: false });
        if (url.pathname === "/rest/v1/season_participants")
          return Response.json(
            participant ? [{ player_name: coach.playerName }] : [],
          );
        if (url.pathname === "/rest/v1/discord_links")
          return Response.json(
            linked
              ? [
                  {
                    discord_user_id: user,
                    discord_username: coach.discordUsername,
                    user_id: "person",
                  },
                ]
              : [],
          );
        if (url.pathname === "/rest/v1/seasons") {
          assert.equal(url.searchParams.get("id"), "eq." + genesisRoom);
          if (req.method === "PATCH") {
            if (collision) {
              collision = false;
              row.updated_at = new Date(Date.now() + 10).toISOString();
              row.season_data.readyPlayerIdsByWeek[9].push(1);
              return Response.json([]);
            }
            const incoming = await req.json();
            // Model the database's atomic UPDATE ... WHERE updated_at = ...
            if (url.searchParams.get("updated_at") !== "eq." + row.updated_at)
              return Response.json([]);
            row = incoming;
            return Response.json([{ updated_at: row.updated_at }]);
          }
          return Response.json([
            watching ? { ...row, id: genesisRoom, user_id: "person" } : row,
          ]);
        }
      }
      if (url.host === "discord.com") {
        if (url.pathname === "/api/v10/channels/" + PVP_PARENT_CHANNEL_ID)
          return Response.json({
            id: PVP_PARENT_CHANNEL_ID,
            guild_id: "123456789012345681",
          });
        const path = "/api/v10/channels/" + thread;
        if (
          watching &&
          req.method === "GET" &&
          url.pathname === path + "/messages"
        ) {
          assert.ok(url.searchParams.get("after"));
          return Response.json([
            {
              id: "123456789012345687",
              channel_id: thread,
              type: 0,
              author: { id: user },
              timestamp: new Date(Date.now() - 1000).toISOString(),
              content: "https://twitch.tv/coach",
            },
          ]);
        }
        if (url.pathname === path)
          return Response.json({
            id: thread,
            parent_id: PVP_PARENT_CHANNEL_ID,
            guild_id: watching ? "123456789012345681" : "999",
            type: 11,
          });
        if (
          url.pathname === path + "/messages" ||
          url.pathname === path + "/messages/" + summary
        ) {
          if (failOnce) {
            failOnce = false;
            return new Response(null, { status: 503 });
          }
          const payload = await req.json();
          assert.deepEqual(payload.allowed_mentions.parse, []);
          if (req.method === "POST") {
            posts++;
            assert.equal(payload.enforce_nonce, true);
          } else {
            assert.equal(req.method, "PATCH");
            patches++;
          }
          content = payload.content;
          return Response.json({ id: summary });
        }
      }
      unknown.push(req.url);
      return new Response(null, { status: 500 });
    },
  );
  const web = async (payload: object, token = true) =>
    website(
      new Request("https://app.invalid/api/genesis/picks", {
        method: "POST",
        headers: token ? { Authorization: "Bearer fixture" } : {},
        body: JSON.stringify({ viewer: user, ...payload }),
      }),
    );
  const send = async (type: number, data: object, guild = "999") => {
    const body = JSON.stringify({
      type,
      data,
      guild_id: guild,
      channel_id: thread,
      member: { user: { id: user, username: "Coach A" }, roles: ["3"] },
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const res = await discord(
      new Request("https://app.invalid/api/discord/interactions", {
        method: "POST",
        body,
        headers: {
          "x-signature-timestamp": ts,
          "x-signature-ed25519": sign(
            null,
            Buffer.from(ts + body),
            privateKey,
          ).toString("hex"),
        },
      }),
    );
    return res.json();
  };
  assert.equal((await web(input, false)).status, 401);
  participant = false;
  assert.equal((await web(input)).status, 403);
  participant = true;
  linked = false;
  assert.equal((await web(input)).status, 403);
  linked = true;
  assert.equal(
    (await web({ ...input, viewer: "111111111111111111" })).status,
    403,
  );
  const blankRow = structuredClone(row);
  const reset = () => {
    row = structuredClone(blankRow);
    posts = 0;
    patches = 0;
    content = "";
  };
  const modal = await send(3, {
    custom_id: "genesis_pick:" + genesisRoom + ":" + m.id + ":home",
  });
  assert.equal(modal.type, 9, JSON.stringify(modal));
  const field = modal.data.components[0].components[0];
  assert.match(modal.data.title, /lock/i);
  const submission = {
    custom_id: modal.data.custom_id,
    components: [
      { components: [{ custom_id: field.custom_id, value: "175" }] },
    ],
  };
  const result = await (
    await web({ ...input, discordUserId: "bogus", threadId: "bogus" })
  ).json();
  assert.ok(result.synced, JSON.stringify({ result, unknown }));
  assert.equal(result.available, 100);
  assert.equal(result.pick.discordUserId, user);
  assert.match(content, /\$400/);
  assert.match(content, /Submitted picks and wagers are final/);
  assert.equal(posts, 1);
  assert.ok(row.season_data.readyPlayerIdsByWeek[9].includes(1));
  const afterFirstSync = patches;
  // The Discord modal was opened before the website confirmed the wager.
  const button = {
    custom_id: "genesis_pick:" + genesisRoom + ":" + m.id + ":home",
  };
  assert.match((await send(3, button)).data.content, /already locked/);
  assert.match((await send(5, submission)).data.content, /already locked/);
  for (const revision of [null, result.pick.pickedAt]) {
    assert.equal((await web({ ...input, revision, wager: 90 })).status, 409);
  }
  assert.deepEqual(
    row.season_data.genesisPicks!.matchups[1].picks[user],
    result.pick,
  );
  assert.equal(posts, 1);
  assert.equal(patches, afterFirstSync);
  assert.equal(genesisAvailableBankroll(row.season_data, user), 100);
  reset();
  const reply = await send(5, submission);
  assert.match(reply.data.content, /pick locked/i);
  await tasks.shift()!();
  assert.match(content, /Tennessee/);
  assert.match(content, /\$175/);
  const current = row.season_data.genesisPicks!.matchups[1].picks[user];
  assert.equal(
    (await web({ ...input, revision: revision(current) })).status,
    409,
  );
  assert.equal((await web(input)).status, 409);
  assert.match((await send(5, submission)).data.content, /already locked/);
  assert.equal(genesisAvailableBankroll(row.season_data, user), 325);
  assert.equal(posts, 1);
  reset();
  failOnce = true;
  const pending = await (
    await web({ ...input, side: "home", wager: 77 })
  ).json();
  assert.equal((await web(input)).status, 409);
  assert.equal(pending.synced, false);
  assert.equal(row.season_data.genesisPicks!.matchups[1].pickSyncPending, true);
  assert.equal(genesisAvailableBankroll(row.season_data, user), 423);
  await tasks.shift()!();
  assert.match(content, /\$77/);
  assert.equal(posts, 1);
  assert.equal(
    row.season_data.genesisPicks!.matchups[1].pickSyncPending,
    false,
  );
  reset();
  const requests = await Promise.all(
    [80, 85].map((wager) => web({ ...input, wager })),
  );
  assert.deepEqual(requests.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    Object.keys(row.season_data.genesisPicks!.matchups[1].picks).length,
    1,
  );
  const db = createClient("https://fixture.invalid", "fixture");
  const otherCoaches = ["111111111111111111", "222222222222222222"];
  const simultaneous = await Promise.all(
    otherCoaches.map((discordUserId) =>
      commitWager(db, row, { discordUserId, discordUsername: "Guest" }, input),
    ),
  );
  assert.ok(simultaneous.every((r) => !r.error));
  assert.ok(await syncWager(db, m.id));
  assert.equal(
    Object.keys(row.season_data.genesisPicks!.matchups[1].picks).length,
    3,
  );
  for (const id of otherCoaches) assert.ok(content.includes(id));
  assert.equal(posts, 1);
  // Same signed bot and room as the picks above. Never post a public check-in.
  const before = structuredClone(row.season_data.genesisPicks);
  row.season_data.readyPlayerIdsByWeek[9] = [2];
  const command = { name: "rta" };
  const guild = "123456789012345681";
  assert.match((await send(2, command)).data.content, /league server/);
  linked = false;
  assert.match((await send(2, command, guild)).data.content, /link/i);
  assert.deepEqual(row.season_data.readyPlayerIdsByWeek[9], [2]);
  linked = true;
  const response = await send(2, command, guild);
  assert.equal(response.data.flags, 64);
  assert.match(response.data.content, /Baylor is ready/);
  assert.match((await send(2, command, guild)).data.content, /already/);
  assert.deepEqual(row.season_data.readyPlayerIdsByWeek[9], [2, 1]);
  assert.equal(row.season_data.readySourcesByWeek?.[9]?.[1], "Discord");
  assert.deepEqual(row.season_data.genesisPicks, before);
  assert.equal(posts, 1);
  watching = true;
  const live = () => row.season_data.genesisPicks!.matchups[1];
  live().watch = { since: Date.now() - 20000 };
  live().createdAt = new Date(Date.now() - 30000).toISOString();
  const tickets = structuredClone(live().picks);
  const blocked = await commitWager(db, row, coach, input);
  assert.match(blocked.error || "", /Picks are closed/);
  assert.equal(live().status, "locked");
  assert.equal(live().watch?.notice?.kind, "Twitch");
  assert.deepEqual(live().picks, tickets);
  delete live().watch!.notice;
  const token = Date.parse(live().lockedAt!);
  const pause = { custom_id: "pvp:delay:" + m.id + ":" + token };
  assert.match(
    (await send(3, pause, "999")).data.content,
    /Genesis game thread/,
  );
  const paused = await send(3, pause, guild);
  assert.equal(paused.type, 7, JSON.stringify(paused));
  assert.equal(live().watch?.delayed, true);
  const resume = paused.data.components[0].components[1].custom_id;
  assert.equal((await send(3, { custom_id: resume }, guild)).type, 7);
  assert.equal(live().watch?.delayed, false);
  assert.match((await send(3, pause, guild)).data.content, /no longer active/);
  const report = {
    custom_id: paused.data.components[0].components.find(
      (b: { label: string }) => b.label === "Report disconnect",
    ).custom_id,
  };
  assert.match(
    (await send(3, report, "999")).data.content,
    /Genesis game thread/,
  );
  assert.match(
    (await send(3, report, guild)).data.content,
    /grading is paused/,
  );
  assert.equal(live().ruling?.kind, "reported");
  assert.equal(live().status, "locked");
  assert.deepEqual(live().picks, tickets);
  assert.match((await send(3, report, guild)).data.content, /already has/);
  assert.match(
    (await send(3, { custom_id: resume }, guild)).data.content,
    /no longer active/,
  );
  assert.equal(posts, 1);
  process.env.GENESIS_WEEK_PUBLISH = "enabled";
  const api = await import("../app/api/genesis/rulings/route");
  const read = (auth = true) =>
    api.GET(
      new Request("https://fixture.invalid/rulings", {
        headers: auth ? { authorization: "Bearer fixture" } : {},
      }),
    );
  const version = row.updated_at;
  const save = (v: string) =>
    api.PUT(
      new Request("https://fixture.invalid/rulings", {
        method: "PUT",
        headers: { authorization: "Bearer fixture" },
        body: JSON.stringify({
          id: live().id,
          kind: "replay",
          version: v,
          note: "Play again",
        }),
      }),
    );
  assert.equal((await read(false)).status, 403);
  const board = await (await read()).json();
  assert.equal(board.version, version);
  assert.equal(board.games[0].id, live().id);
  assert.equal((await save("stale")).status, 409);
  assert.equal((await save(version)).status, 200);
  assert.equal(live().ruling?.kind, "replay");
  assert.deepEqual(live().picks, tickets);
  assert.equal((await save(version)).status, 409);
  assert.equal(posts, 1);
  assert.equal(journalEntries,1);
  assert.deepEqual(unknown, []);
});
