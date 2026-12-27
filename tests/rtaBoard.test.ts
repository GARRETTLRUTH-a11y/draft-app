import test from "node:test";
import assert from "node:assert/strict";
import { boardMessage, selectBoard, type BoardPost } from "../lib/rtaBoard";
import { deliverBoard, gameState, inGame } from "../lib/readyNotice";
import { rtaPost } from "../lib/rtaPosts";
import { matchPrompt } from "../lib/rtaPrompt";
import { genesisRoom } from "../lib/genesisRelease";
import type { SeasonData } from "../lib/season";
const app = "123456789012345678",
  channel = "223456789012345678",
  id = "323456789012345678";
const opts = { app, channel, token: "fake", ready: [1, 14, 20] };
const legacy: BoardPost = {
  id,
  channel_id: channel,
  author: { id: app },
  content: "",
  embeds: [{ title: "Week 4 2029 · RTA update · 5 left" }],
  components: [{ components: [{ custom_id: "ready:" + genesisRoom }] }],
};
function room() {
  return {
    seasonYear: 2029,
    currentWeek: 5,
    periodLabel: "Week 4",
    readyPlayerIdsByWeek: { 5: Array.from({ length: 13 }, (_, i) => i + 1) },
    extensionRequests: [],
    players: Array.from({ length: 20 }, (_, i) => ({
      id: i + 1,
      name: ["Garrett"][i] || "Coach " + (i + 1),
      team: i === 19 ? "Houston" : i === 0 ? "Baylor" : "School " + (i + 1),
    })),
    cpuTerms: [{ season: 2029, from: 5, team: "Houston" }],
    advanceWindow: {
      startsAt: "2026-12-25T00:00:00.000Z",
      exactAt: "2026-12-25T03:00:00.000Z",
    },
  } as unknown as SeasonData;
}
test("One compact roster with two sources, a prominent advance window and no autopilot in the count", () => {
  const r = room(),
    b = boardMessage(r, opts.ready);
  assert.match(b.content, /48-hour target/);
  assert.match(b.content, /72 hours total with commissioner approval/);
  assert.match(b.content, /rare circumstances/);
  assert.deepEqual(b.embeds, []);
  assert.deepEqual(b.allowed_mentions, { parse: [] });
  assert.equal(b.flags, 4096);
  assert.equal(
    b.content.match(/⏰ Next Advance · <t:\d+:f> – <t:\d+:f>/g)?.length,
    2,
  );
  assert.match(b.content, /14 of 19 ready · 5 waiting/);
  assert.match(b.content, /🟢 \*\*Garrett\*\* · Baylor/);
  assert.match(b.content, /🔴 \*\*Coach 16\*\*/);
  assert.match(b.content, /🟡 \*\*Coach 20\*\* · Houston/);
  assert.equal(b.content.match(/🟢/gu)?.length, 14);
  assert.ok(b.content.includes("\n\n### Ready · 14\n"));
  assert.deepEqual(rtaPost(r, "status", undefined, opts.ready), b);
  const timestamp = "2026-12-24T10:00:00Z";
  assert.deepEqual(
    matchPrompt([{ ...legacy, content: b.content, timestamp }], app, r),
    { postedAt: timestamp },
  );
});
test("Only sections have gaps, with distinct vacation and autopilot dots", () => {
  const r = room();
  r.readyPlayerIdsByWeek[5] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  r.players[0].onVacation = true;
  r.players[12].onVacation = true;
  r.players[19].onVacation = true;
  const { content } = boardMessage(r, [20]);
  assert.match(content, /11 of 19 ready · 7 waiting/);
  assert.match(content, /### Vacation · 1\n🔵 \*\*Coach 13/);
  assert.match(content, /🔵 \*\*Garrett\*\* · Baylor · Vacation/);
  assert.match(content, /### Autopilot · Excluded · 1\n🟡 \*\*Coach 20/);
  assert.doesNotMatch(content, /⚪|CPU|\n\n(?:🔴|🟢|🔵|🟡)/u);
});
test("Away, unresponsive and custom plans remain clear, names cannot ping, and long rosters fit", () => {
  const r = room();
  r.players[14].onVacation = true;
  r.players[15].noResponse24h = true;
  r.advanceWindow!.customText = "After the game @everyone";
  r.players[16].name = "a**\n<@12345>";
  const b = boardMessage(r);
  assert.match(b.content, /🔵 \*\*Coach 15/);
  assert.match(b.content, /No Response 24h\+ · 1\n🔴/);
  assert.match(b.content, /Next Advance · After the game/);
  assert.doesNotMatch(b.content, /@|<t:/);
  for (const p of r.players) {
    p.name = "Very long coach".repeat(4);
    p.team = "Very long team".repeat(5);
  }
  const text = boardMessage(r).content;
  assert.ok(text.length <= 2000);
  assert.ok((text.match(/Very long coach/g)?.length ?? 0) >= 20);
});
test("In-game check-ins expire and never transfer with a change of team", () => {
  const r = room(),
    g = gameState(r, [1, 3], 200);
  r.players[2].team = "New school";
  assert.deepEqual(inGame(r, g, 201), [1]);
  assert.equal(inGame(r, g, 3600201), undefined);
});
test("Convert the current yellow status once, then edit the same ID on check-in, clear and time change", async () => {
  let prior = legacy;
  const edits: string[] = [];
  const request: typeof fetch = async (url, init) => {
    if (init?.method === "GET")
      return Response.json(String(url).endsWith(id) ? prior : [prior]);
    assert.equal(init?.method, "PATCH");
    assert.ok(String(url).endsWith("/" + id));
    edits.push(String(url));
    const body = JSON.parse(String(init.body));
    assert.deepEqual(body.embeds, []);
    assert.deepEqual(body.allowed_mentions.parse, []);
    prior = { ...prior, ...body };
    return Response.json(prior);
  };
  const r = room();
  assert.deepEqual(await deliverBoard(r, opts, request), {
    status: "posted",
    id,
  });
  const stored = { ...opts, message: id };
  assert.equal((await deliverBoard(r, stored, request)).status, "already");
  r.readyPlayerIdsByWeek[5].push(15);
  await deliverBoard(r, stored, request);
  assert.match(prior.content!, /15 of 19 ready/);
  r.readyPlayerIdsByWeek[5].pop();
  await deliverBoard(r, stored, request);
  assert.match(prior.content!, /14 of 19 ready/);
  r.advanceWindow!.customText = "After Baylor";
  await deliverBoard(r, { ...stored, allowCreate: true }, request);
  assert.match(prior.content!, /After Baylor/);
  assert.equal(edits.length, 4);
});
test("No duplicate posts on a failed read, no adoption of other weeks, users or channels", async () => {
  const r = room(),
    wrong = { ...legacy, author: { id: channel } };
  assert.equal(
    selectBoard(
      [
        wrong,
        { ...legacy, channel_id: app },
        { ...legacy, components: [] },
        { ...legacy, embeds: [{ title: "Week 3 2029 · RTA update · 4 left" }] },
      ],
      r,
      app,
      channel,
    ),
    undefined,
  );
  assert.equal(
    (await deliverBoard(r, opts, async () => Response.json([]))).status,
    "skipped",
  );
  const manual = { ...opts, allowCreate: true };
  await assert.rejects(
    deliverBoard(r, manual, async () => new Response(null, { status: 503 })),
    /GET failed/,
  );
  await assert.rejects(
    deliverBoard(r, { ...manual, message: id }, async () =>
      Response.json(wrong),
    ),
    /Unexpected weekly board/,
  );
  const calls: string[] = [];
  const result = await deliverBoard(r, manual, async (_, init) => {
    calls.push(init!.method!);
    if (init?.method === "GET") return Response.json([]);
    const b = JSON.parse(String(init?.body));
    assert.equal(b.flags, 4096);
    assert.equal(b.enforce_nonce, true);
    assert.ok(b.nonce);
    return Response.json({ ...legacy, ...b });
  });
  assert.deepEqual(calls, ["GET", "POST"]);
  assert.equal(result.id, id);
});

test("waiting rows distinguish verified games from streams, stale info, byes and rulings", () => {
  const r = room(),
    now = Date.now();
  const slate = {
    year: 2029,
    stage: 5,
    at: now,
    byes: ["School 15"],
    games: [
      { away: "School 16", home: "Arkansas", final: "10–17" },
      { away: "School 17", home: "Baylor State", final: null },
    ],
  };
  const m = {
    id: "g",
    awayTeam: "School 18",
    homeTeam: "School 19",
    seasonYear: 2029,
    seasonWeek: 5,
    status: "locked",
    watch: { since: now, stream: { url: "https://twitch.tv/game", at: now } },
  } as NonNullable<SeasonData["genesisPicks"]>["matchups"][number];
  r.genesisPicks = { matchups: [m] };
  const show = () => boardMessage(r, [], undefined, slate).content;
  assert.match(show(), /School 15 · 🗓️ Bye · RTA Only/);
  assert.match(show(), /School 16 · ✅ Final · RTA Only/);
  assert.match(show(), /School 17 · ⏳ Needs to Play/);
  assert.equal(show().match(/▶️ Playing/g)?.length, 2);
  assert.doesNotMatch(show(), /Baylor · /);
  m.watch = undefined;
  assert.doesNotMatch(show(), /Playing/);
  m.status = "voided";
  m.voidReason = "auto_sim";
  assert.match(show(), /✳️ Fair Sim/);
  slate.stage = 4;
  assert.doesNotMatch(show(), /RTA Only/);
});

test("waiting coaches get opponent, local confirmed kickoff and next PvPs, never proposed times", () => {
  const r = room(),
    at = Date.now();
  const g = {
    seasonYear: 2029,
    seasonWeek: 5,
    awayTeam: "School 16",
    homeTeam: "School 17",
    status: "open",
    kickoffProposal: { status: "pending", at: "2030-01-01T01:00:00Z" },
  } as NonNullable<SeasonData["genesisPicks"]>["matchups"][number];
  r.genesisPicks = { matchups: [g] };
  const slate = {
    at,
    year: 2029,
    stage: 5,
    byes: [],
    games: [
      { away: "Arkansas", home: "School 15", final: null },
      { away: "School 14", home: "Houston", final: null },
    ],
    nextPvp: [
      { away: "Baylor", home: "School 18" },
      { away: "Houston", home: "School 19" },
    ],
  };
  const show = () => boardMessage(r, [], undefined, slate).content;
  assert.match(show(), /School 16 · ⏳ Needs to Play at School 17 · TBD/);
  assert.match(show(), /School 15 · ⏳ Needs to Play vs CPU\n/);
  assert.match(show(), /School 14 · ⏳ Needs to Play vs CPU\n/);
  g.cpuOnly = true;
  assert.match(show(), /School 16 · ⏳ Needs to Play vs CPU\n/);
  g.cpuOnly = false;
  assert.match(show(), /Next Week’s PvPs · Week 5\n• Baylor at School 18$/);
  g.scheduledKickoffAt = "2030-01-02T01:00:00Z";
  const time = "<t:" + Date.parse(g.scheduledKickoffAt) / 1000 + ":f>";
  assert.ok(show().includes("vs School 16 · " + time));
  assert.ok(show().includes("at School 17 · " + time));
  slate.at -= 3600001;
  assert.doesNotMatch(show(), /Next Week’s|Arkansas/);
});
