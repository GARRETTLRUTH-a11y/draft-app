import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { initial } from "../components/hub/sample";
import { parseKickoffChat as parse, localKickoff } from "../lib/kickoffTime";
import {
  expire,
  chooseZone,
  suggest,
  kickoffCard,
  schedulable,
  vote,
} from "../lib/kickoff";
import { advanceWatch } from "../lib/pvpWatch";
import { genesisRoom } from "../lib/genesisRelease";
import { PVP_PARENT_CHANNEL_ID } from "../lib/discordPvpThreads";
import { GET as tick } from "../app/api/genesis/pvp/scheduled/route";
import { POST as discord } from "../app/api/discord/interactions/route";
import { wagerClosed } from "../lib/weeklyWager";

const monday = Date.parse("2026-12-21T20:00:00Z");
const thread = "1590120000000000000",
  guild = "1590120000000000001",
  app = "1590120000000000002",
  message = "1590120000000000003";
const away = "1590120000000000004",
  home = "1590120000000000005",
  other = "1590120000000000006",
  ra = "1590120000000000007",
  rh = "1590120000000000008";
function fixture(now = monday) {
  const room = structuredClone(initial);
  const game = room.genesisPicks!.matchups[1];
  game.threadId = thread;
  game.createdAt = new Date(now - 120000).toISOString();
  game.watch = { since: now - 120000, kickoffSince: now - 90000 };
  room.genesisPicks = { matchups: [game] };
  room.discordTeamRoleIds = { LSU: ra, Tennessee: rh };
  return { room, game };
}
test("Kickoff times use the proposed zone, local calendar and daylight saving", () => {
  for (const s of [
    "8 pm eastern",
    "8PM ET?",
    "Can we do 8:00 p.m. EST tonight?",
    "8pm ET",
    "<@" + away + "> how about 8 pm est?",
  ])
    assert.equal(parse(s, monday)?.at, "2026-12-22T01:00:00.000Z", s);
  assert.equal(
    parse("tomorrow 8:30 PM CT", monday)?.at,
    "2026-12-23T02:30:00.000Z",
  );
  assert.equal(parse("Wed 7pm MT", monday)?.at, "2026-12-24T02:00:00.000Z");
  assert.equal(
    parse("tomorrow 12 am PT", Date.parse("2026-12-22T06:10:00Z"))?.at,
    "2026-12-22T08:00:00.000Z",
  );
  assert.equal(
    parse("8 pm eastern", Date.parse("2026-07-04T14:00:00Z"))?.at,
    "2026-07-05T00:00:00.000Z",
  );
  assert.equal(localKickoff("2026-11-01", "01:30", "America/New_York"), null);
  assert.equal(localKickoff("2026-03-08", "02:30", "America/New_York"), null);
});
test("Ignore ambiguity, past times, unavailable coaches, quotes and unrelated times", () => {
  for (const s of [
    "8",
    "8 wins",
    "won by 8",
    "tonight 8 or 9pm?",
    "8PM or 9PM",
    "7pm to 8pm",
    "2pm today ET",
    "11am today",
    "tomorrow morning at 8",
    "I'll be working at 8pm",
    "I can’t do 8pm",
    "8 pm doesn’t work",
    "after 8 pm ET",
    "8pm CT or ET",
    "8pm UTC",
    "13pm",
    "8:88pm",
    "next Tuesday 8pm",
    "tomorrow tonight 9PM",
    "tomorrow 8:30pm 12/25",
    "just got off at 8 pm yesterday",
    "> 8pm",
    "https://example.org/8pm",
    "8 pm is too early",
  ])
    assert.equal(parse(s, monday), null, s);
});
test("Changing a proposal clears agreement and never shifts a lock until both seats confirm", () => {
  const { room, game } = fixture();
  const first = suggest(game, parse("8pm ET", monday)!, "100", monday);
  assert.ok(schedulable(room, game, monday));
  const one = vote(first, "confirm", away, "away", "100", "101", monday);
  assert.equal(vote(one, "confirm", away, "home", "100", "102", monday), one);
  assert.equal(vote(one, "confirm", other, "away", "100", "102", monday), one);
  assert.equal(one.scheduledKickoffAt, undefined);
  const counter = suggest(one, parse("9pm ET", monday)!, "103", monday);
  assert.deepEqual(counter.kickoffProposal?.votes, {});
  assert.equal(
    vote(counter, "confirm", home, "home", "100", "104", monday),
    counter,
  );
  const second = vote(counter, "confirm", home, "home", "103", "105", monday);
  const confirmed = vote(second, "confirm", away, "away", "103", "106", monday);
  assert.equal(confirmed.scheduledKickoffAt, "2026-12-22T02:00:00.000Z");
  assert.equal(kickoffCard(confirmed).components.length, 0);
  assert.equal(
    suggest(confirmed, parse("10pm ET", monday)!, "107", monday),
    confirmed,
  );
  const rescheduling = suggest(
    confirmed,
    parse("10pm ET", monday)!,
    "108",
    monday,
    true,
  );
  const declined = vote(
    rescheduling,
    "decline",
    home,
    "home",
    "108",
    "109",
    monday,
  );
  assert.equal(declined.scheduledKickoffAt, confirmed.scheduledKickoffAt);
  assert.equal(
    vote(declined, "confirm", away, "away", "108", "110", monday),
    declined,
  );
  const at = Date.parse(confirmed.scheduledKickoffAt!);
  assert.ok(
    !wagerClosed(room, confirmed, at - 1) && wagerClosed(room, confirmed, at),
  );
  assert.equal(expire(counter, true, at).kickoffProposal?.status, "expired");
  assert.equal(
    advanceWatch(room, confirmed, at, null).genesisPicks!.matchups[0].status,
    "locked",
  );
  assert.ok(!schedulable({ ...room, currentWeek: 2 }, game, monday));
  assert.ok(
    !schedulable(
      { ...room, cpuTerms: [{ team: "LSU", season: 2029, from: 4 }] },
      game,
      monday,
    ),
  );
  assert.ok(!schedulable(room, { ...game, status: "locked" }, monday));
  assert.ok(!schedulable(room, { ...game, status: "voided" }, monday));
});

test("Verified PvP thread to signed Discord votes, including simultaneous writes, counter time, and replays", async (t) => {
  const env = { ...process.env };
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    GENESIS_WEEK_PUBLISH: "enabled",
    GENESIS_RELEASE_MODE: "members",
    GENESIS_ROOM_ID: genesisRoom,
    GENESIS_LEAGUE_ID: "123",
    NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "mock",
    SUPABASE_SERVICE_ROLE_KEY: "mock",
    DYNASTY_API_KEY: "mock",
    DISCORD_APPLICATION_ID: app,
    DISCORD_BOT_TOKEN: "mock",
    DISCORD_CHANNEL_ID: thread,
    CRON_SECRET: "mock",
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
  const now = Date.now();
  const { room } = fixture(now);
  let row = {
    season_data: room,
    updated_at: new Date(now - 10000).toISOString(),
  };
  const game = () => row.season_data.genesisPicks!.matchups[0];
  let index = BigInt(now - 5000 - 1420070400000) << BigInt(22);
  const id = () => String(++index);
  const msg = {
    id: id(),
    author: { id: away },
    timestamp: new Date(now - 5000).toISOString(),
    type: 0,
    channel_id: thread,
    content: "Tomorrow 8 PM Eastern",
  };
  const chat = [
    msg,
    {
      ...msg,
      id: id(),
      author: { id: home, bot: true },
      content: "9 PM tomorrow",
    },
    { ...msg, id: id(), author: { id: other }, content: "tomorrow 3 PM" },
    {
      ...msg,
      id: id(),
      edited_timestamp: msg.timestamp,
      content: "tomorrow 4 PM",
    },
  ];
  let posts = 0,
    edits = 0,
    collision = false,
    card: ReturnType<typeof kickoffCard> | undefined;
  const responses: string[] = [];
  let ownerId = "1590120000000000099";
  let actions: string[] = [];

  const unexpected: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init),
        url = new URL(req.url),
        path = url.pathname;
      if (url.host === "dynasty.prestonchoate.dev")
        return new Response(null, { status: 503 });
      if (url.host === "fixture.invalid") {
        if (path === "/storage/v1/object/list/genesis-league-desk")
          return Response.json([]);
        if (path === "/storage/v1/bucket/genesis-league-desk")
          return Response.json({ public: false });
        if (path === "/rest/v1/discord_links") {
          if (url.searchParams.get("select") === "u:user_id,d:discord_user_id")
            return Response.json([]);
          const who = url.searchParams.get("discord_user_id")!.slice(3);
          return Response.json(who === home ? [] : [{ user_id: who }]);
        }
        if (path === "/rest/v1/season_participants") {
          if (url.searchParams.get("select") === "u:user_id,n:player_name")
            return Response.json([]);
          const team =
            url.searchParams.get("user_id") === "eq." + away ? "LSU" : "Baylor";
          return Response.json([
            { player_name: room.players.find((p) => p.team === team)!.name },
          ]);
        }
        if (path === "/rest/v1/seasons") {
          if (url.searchParams.get("select") === "user_id")
            return Response.json([{ user_id: ownerId }]);
          if (req.method === "PATCH") {
            if (collision) {
              collision = false;
              row.updated_at = new Date(
                Date.parse(row.updated_at) + 1,
              ).toISOString();
              return Response.json([]);
            }
            if (url.searchParams.get("updated_at") !== "eq." + row.updated_at)
              return Response.json([]);
            row = await req.json();
            return Response.json([{ updated_at: row.updated_at }]);
          }
          return Response.json([row]);
        }
      }
      if (url.host === "discord.com") {
        if (req.method === "GET" && [
          "/api/v10/guilds/" + guild + "/channels",
          "/api/v10/guilds/" + guild + "/roles",
          "/api/v10/guilds/" + guild + "/scheduled-events",
        ].includes(path)) return Response.json([]);
        if (req.method === "GET" && path === "/api/v10/guilds/" + guild + "/members/" + app)
          return Response.json({ roles: [] });
        if (path === "/api/v10/channels/" + PVP_PARENT_CHANNEL_ID)
          return Response.json({ id: PVP_PARENT_CHANNEL_ID, guild_id: guild });
        const base = "/api/v10/channels/" + thread;
        if (path === base + "/messages/" + msg.id && req.method === "GET")
          return Response.json(msg);
        if (path === base + "/messages/" + message && req.method === "GET")
          return Response.json({
            ...card,
            id: message,
            channel_id: thread,
            author: { id: app, bot: true },
          });
        if (path === base)
          return Response.json({
            id: thread,
            type: 11,
            parent_id: PVP_PARENT_CHANNEL_ID,
            guild_id: guild,
          });
        if (path === base + "/messages" && req.method === "GET")
          return Response.json(
            chat.filter(
              (m) => BigInt(m.id) > BigInt(url.searchParams.get("after")!),
            ),
          );
        if (
          (req.method === "POST" && path === base + "/messages") ||
          (req.method === "PATCH" && path === base + "/messages/" + message)
        ) {
          if (req.method === "POST") posts++;
          else edits++;
          card = await req.json();
          return Response.json({ id: message, channel_id: thread });
        }
        if (path === "/api/v10/webhooks/" + app + "/mock/messages/@original") {
          const reply = await req.json();
          responses.push(reply.content);
          actions =
            reply.components?.[0]?.components?.map(
              (b: { custom_id: string }) => b.custom_id,
            ) ?? [];
          return Response.json({});
        }
      }
      unexpected.push(url.host + path);
      throw Error("Unmocked request");
    },
  );
  const timer = () =>
    tick(
      new Request("https://app.invalid/api/genesis/pvp/scheduled", {
        headers: { authorization: "Bearer mock" },
      }),
    );
  assert.equal((await timer()).status, 200);
  assert.equal(posts, 1);
  assert.equal(game().kickoffProposal?.id, msg.id);
  assert.ok(game().kickoffProposal?.votes.away);
  assert.equal(game().scheduledKickoffAt, undefined);
  assert.match(card!.content, /LSU at Tennessee/);
  assert.deepEqual(card!.allowed_mentions.parse, []);
  await timer();
  assert.equal(posts, 1);
  assert.equal(edits, 0);
  const send = async (
    who: string,
    custom: string,
    options: {
      type?: number;
      guild?: string;
      message?: string;
      roles?: string[];
      time?: string;
      slash?: boolean;
    } = {},
  ) => {
    const data = options.slash
      ? {
          name: "schedule",
          options: [
            { name: "date", value: "tomorrow" },
            { name: "time", value: "7:00 PM" },
            { name: "timezone", value: "America/Denver" },
          ],
        }
      : {
          custom_id: custom,
          components: options.time
            ? [{ components: [{ custom_id: "time", value: options.time }] }]
            : [],
        };
    const body = JSON.stringify({
      id: id(),
      type: options.type ?? 3,
      application_id: app,
      token: "mock",
      guild_id: options.guild ?? guild,
      channel_id: thread,
      message: { id: options.message ?? message },
      member: {
        user: { id: who },
        roles: options.roles ?? [who === away ? ra : rh],
      },
      data,
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const r = await discord(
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
    const result = await r.json();
    return result;
  };
  const run = async () => {
    await Promise.all(tasks.splice(0).map((fn) => fn()));
  };
  const button = (i: number) => card!.components[0].components[i].custom_id;
  const original = button(0);
  await send(other, original);
  await run();
  assert.match(responses.at(-1)!, /Only the two/);
  await send(home, original, { roles: [ra, rh] });
  await run();
  await send(away, original, { message: other });
  await run();
  await send(away, original, { guild: thread });
  await run();
  assert.deepEqual(Object.keys(game().kickoffProposal!.votes), ["away"]);
  assert.equal((await send(away, original)).type, 5);
  await run();
  assert.equal(game().scheduledKickoffAt, undefined);
  assert.match(card!.content, /LSU confirmed/);
  const modal = await send(home, button(1));
  assert.equal(modal.type, 9);
  await send(home, modal.data.custom_id, {
    type: 5,
    time: "tomorrow 930",
  });
  await run();
  assert.deepEqual(game().kickoffProposal?.votes, {});
  assert.match(card!.content, /Which time zone/);
  const zone = button(1);
  assert.match(zone, /zoneCT/);
  await send(away, zone);
  await run();
  assert.equal(game().kickoffProposal?.zone, "");
  await send(home, zone);
  await run();
  assert.ok(game().kickoffProposal?.votes.home);
  assert.equal(game().kickoffProposal?.zone, "America/Chicago");
  assert.equal(game().scheduledKickoffAt, undefined);
  const latest = button(0);
  await send(away, original);
  await run();
  assert.deepEqual(Object.keys(game().kickoffProposal!.votes), ["home"]);
  collision = true;
  await send(away, latest);
  await send(home, latest);
  await run();
  assert.equal(
    game().scheduledKickoffAt,
    parse("tomorrow 9:30 PM central", Date.now())?.at,
  );
  assert.equal(game().scheduledKickoffTimeZone, "America/Chicago");
  assert.equal(game().kickoffScheduleMessageId, message);
  assert.equal(posts, 1);
  assert.match(card!.content, /Kickoff confirmed/);
  assert.deepEqual(card!.components, []);
  const before = game().scheduledKickoffAt;
  await send(home, latest);
  await run();
  await send(away, "", { type: 2, slash: true });
  await run();
  assert.equal(game().kickoffProposal?.status, "pending");
  assert.equal(game().scheduledKickoffAt, before);
  await send(away, button(2));
  await run();
  assert.equal(game().kickoffProposal?.status, "declined");
  assert.equal(game().scheduledKickoffAt, before);
  assert.equal(posts, 1);
  assert.deepEqual(unexpected, []);
  await send(away, "", { type: 2, slash: true });
  await run();
  const approve = button(3);
  await send(home, approve);
  await run();
  assert.equal(game().kickoffProposal?.status, "pending");
  ownerId = other;
  await send(other, approve);
  await run();
  assert.equal(game().kickoffProposal?.commissionerConfirmed, true);
  assert.equal(game().kickoffProposal?.status, "confirmed");
  assert.deepEqual(Object.keys(game().kickoffProposal!.votes), ["away"]);
  assert.match(card!.content, /confirmed by the commissioner/);
  game().starterMessageId = message;
  const force = "gr:force:" + game().id;
  await send(away, force);
  await run();
  assert.match(responses.at(-1)!, /Only the linked/);
  await send(other, force);
  await run();
  assert.equal(actions.length, 2);
  const choose = actions[1];
  await send(away, choose);
  await run();
  assert.equal(game().status, "open");
  await send(other, choose);
  await run();
  assert.equal(game().ruling?.winner, game().homeTeam);
  assert.equal(game().voidReason, "force_win");
  await send(other, choose);
  await run();
  assert.match(responses.at(-1)!, /active current-week/);
  assert.doesNotMatch(JSON.stringify(row), /Tomorrow 8 PM Eastern/);
});

test("Conversational shorthand prompts for a zone, never a default kickoff", () => {
  for (const s of [
    "8 tonight?",
    "830",
    "9ish",
    "Wanna run at 10?",
    "You good for 930?",
    "Let's shoot for 8:30",
    "tomorrow around 9",
    "8 pm",
    "8?",
  ]) {
    const time = parse(s, monday);
    assert.ok(time?.choices?.ET, s);
    assert.equal(Object.keys(time.choices).length, 4);
    assert.equal(time.zone, "");
  }
  assert.equal(parse("830 est", monday)?.at, "2026-12-22T01:30:00.000Z");
  assert.equal(parse("730 central", monday)?.at, "2026-12-22T01:30:00.000Z");
  assert.equal(parse("9ish", monday)?.wallLabel, "9:00 PM");
  assert.equal(
    parse("In 30 mins?", monday)?.at,
    new Date(monday + 1800000).toISOString(),
  );
  assert.equal(parse("in 30", monday)?.choices, undefined);
  assert.equal(
    parse("8 tonight", Date.parse("2026-12-22T01:30:00Z"))?.choices?.ET,
    undefined,
  );
  for (const text of [
    "8-7",
    "4th and 3",
    "in 30 or 45",
    "can't go in 30",
    "9 points",
    "bet 500",
    "9 is too late",
    "10 yards",
    "in 300 minutes",
    "8:99",
    "tomorrow 730 or 8",
  ])
    assert.equal(parse(text, monday), null, text);
});

test("Floating chat time is not an instant or a vote until its author picks a zone", () => {
  const { game } = fixture();
  const floating = suggest(
    game,
    parse("830 tonight", monday)!,
    "150",
    monday,
    false,
    { user: away, side: "away" },
  );
  const card = kickoffCard(floating);
  assert.match(card.content, /LSU, choose the zone.*8:30 PM/);
  assert.doesNotMatch(card.content, /<t:/);
  assert.equal(card.components[0].components.length, 4);
  assert.equal(
    vote(floating, "confirm", home, "home", "150", "151", monday),
    floating,
  );
  assert.equal(
    chooseZone(floating, "CT", home, "home", "152", monday),
    floating,
  );
  assert.equal(
    chooseZone(floating, "ET", away, "away", "153", monday + 6 * 3600000),
    floating,
  );
  const selected = chooseZone(floating, "PT", away, "away", "154", monday);
  assert.equal(selected.kickoffProposal?.at, "2026-12-22T04:30:00.000Z");
  assert.equal(selected.scheduledKickoffAt, undefined);
  assert.ok(selected.kickoffProposal?.votes.away);
  assert.equal(
    vote(selected, "confirm", away, "away", "150", "155", monday),
    selected,
  );
});
