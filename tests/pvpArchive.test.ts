import assert from "node:assert/strict";
import { test } from "node:test";
import { PVP_PARENT_CHANNEL_ID as parent } from "../lib/discordPvpThreads";
import { genesisRoom } from "../lib/genesisRelease";
import {
  activeBatch,
  archiveGame,
  archiveReport,
  completed,
  queueArchive,
} from "../lib/pvpArchive";
import { archivePending, closeThread, due } from "../lib/pvpArchiveSync";
import { publishWeek } from "../lib/weekDelivery";
import type { Plan } from "../lib/weekPrep";
import type { GenesisPickMatchup as Game, SeasonData } from "../lib/season";
const bot = "122222222222222222",
  guild = "133333333333333333";
function production() {
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    GENESIS_RELEASE_MODE: "members",
    GENESIS_ROOM_ID: genesisRoom,
    GENESIS_LEAGUE_ID: "1",
    GENESIS_WEEK_PUBLISH: "enabled",
    DYNASTY_API_KEY: "test",
    SUPABASE_SERVICE_ROLE_KEY: "test",
    NEXT_PUBLIC_SUPABASE_URL: "https://mock.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test",
    DISCORD_CHANNEL_ID: "144444444444444444",
    DISCORD_BOT_TOKEN: "mock",
    DISCORD_PUBLIC_KEY: "test",
    DISCORD_APPLICATION_ID: bot,
    CRON_SECRET: "test",
  });
}
function game(n: number, seasonWeek = 5): Game {
  return {
    id: "game" + n,
    seasonWeek,
    seasonYear: 2029,
    threadId: "15555555555555555" + n,
    threadName: "Colorado at Baylor",
    awayTeam: "Colorado",
    homeTeam: "Baylor",
    status: "settled",
    finalAwayScore: 0,
    finalHomeScore: 7,
    picks: {},
  } as Game;
}
const old = game(1),
  fresh = { ...game(2, 6), status: "open" } as Game;
function season(...matchups: Game[]) {
  return {
    seasonYear: 2029,
    currentWeek: 6,
    genesisPicks: { matchups },
  } as SeasonData;
}
const channel = {
  name: "✅ ⭐ Colorado at Baylor",
  owner_id: bot,
  parent_id: parent,
  guild_id: guild,
  id: old.threadId,
  type: 11,
  thread_metadata: { archived: false, locked: false },
};
test("archive only the most recent prior PvP week after real new threads exist", () => {
  const source = season(
    game(0, 1),
    old,
    fresh,
    { ...game(3), status: "locked" },
    { ...game(4), status: "open", threadPlan: "sim" },
    { ...game(5), cpuOnly: true },
    { ...game(6), seasonYear: 2028 },
    game(7, 6),
    game(8, 7),
  );
  for (const ids of [
    [],
    ["preview-id"],
    [fresh.threadId, "invalid"],
    [old.threadId],
    [fresh.threadId, fresh.threadId],
  ])
    assert.equal(queueArchive(source, ids), source);
  const queued = queueArchive(source, [fresh.threadId], 0);
  const b = activeBatch(queued)!;
  assert.deepEqual(b.pending, [old.threadId]);
  assert.equal(queueArchive(queued, [game(7).threadId]), queued);
  assert.equal(due(b, 1000), false);
  assert.equal(due(b, 120000), true);
  assert.equal(archiveGame(queued, b, old.threadId), old);
  assert.equal(archiveGame(queued, b, fresh.threadId), undefined);
  assert.equal(activeBatch({ ...queued, currentWeek: 7 }), undefined);
  assert.equal(activeBatch({ ...queued, seasonYear: 2030 }), undefined);
  assert.equal(
    archiveGame(season({ ...old, status: "locked" }, fresh), b, old.threadId),
    undefined,
  );
  for (const candidate of [
    season(old, { ...old, id: "repeat" }, fresh),
    season(old, { ...old, threadId: game(9).threadId }, fresh),
    {
      ...season(old, fresh),
      cpuTerms: [{ season: 2029, team: "Colorado", from: 5, until: 6 }],
    },
  ]) {
    assert.equal(queueArchive(candidate, [fresh.threadId]), candidate);
  }
  assert.equal(
    queueArchive(season(game(0, 2), fresh), [fresh.threadId]).pvpArchive
      ?.previous,
    2,
  );
  assert.equal(
    queueArchive(
      season({ ...old, seasonWeek: undefined, stage: "Week 4" }, fresh),
      [fresh.threadId],
    ).pvpArchive?.previous,
    5,
  );
});
test("a plan, pending replay, generic void, tied or missing scores do not count as a completed game", () => {
  for (const patch of [
    { threadPlan: "force", status: "open" },
    { status: "locked", threadPlan: "sim" },
    { status: "voided", voidReason: "void" },
    { ruling: { kind: "replay" } },
    { ruling: { kind: "reported" } },
    { finalAwayScore: 7 },
    { finalHomeScore: undefined },
  ])
    assert.equal(completed({ ...old, ...patch } as Game), false);
  for (const voidReason of ["auto_sim", "force_win", "forfeit"] as const)
    assert.ok(completed({ ...old, status: "voided", voidReason }));
  assert.ok(completed(old));
});
test("only archive a matching unlocked Genesis thread, leaving every other field alone", async (t) => {
  production();
  let current = structuredClone(channel);
  const writes: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://discord.com/api/v10/channels/" + old.threadId);
    if (init.method) {
      writes.push(init.method);
      assert.deepEqual(JSON.parse(String(init.body)), { archived: true });
      current.thread_metadata.archived = true;
    }
    return Response.json(current);
  });
  for (const change of [
    { type: 0 },
    { parent_id: "other" },
    { owner_id: "other" },
    { guild_id: "elsewhere" },
    { name: "LSU at Baylor" },
    { thread_metadata: { archived: false, locked: true } },
  ]) {
    current = { ...channel, ...change };
    assert.equal(await closeThread(old, guild, bot), "skipped");
  }
  assert.deepEqual(writes, []);
  current = structuredClone(channel);
  assert.equal(await closeThread(old, guild, bot), "archived");
  assert.equal(await closeThread(old, guild, bot), "archived");
  assert.deepEqual(writes, ["PATCH"]);
  assert.equal(current.name, channel.name);
  assert.equal(current.thread_metadata.locked, false);
});
test("weekly publication commits archive work with the last successful post and never on partial delivery", async (t) => {
  production();
  const jobs = [fresh, game(3, 6)].map((g, i) => ({
    title: g.threadName,
    text: "matchup",
    key: "key" + i,
    roles: [],
    line: {
      awayTeam: g.awayTeam,
      homeTeam: g.homeTeam,
      spread: 2,
      favorite: g.awayTeam,
      displayLine: "Colorado -2",
    },
  }));
  const plan = {
    stage: 6,
    jobs,
    data: {
      purpose: "lines",
      changes: true,
      year: 2029,
      label: "Week 5",
      revision: "live",
      blockers: [],
      check: { posts: [], include: false },
    },
    target: season(old),
  } as unknown as Plan;
  const saved: SeasonData[] = [];
  const save = async (s: SeasonData) => {
    saved.push(s);
  };
  let posts = 0,
    fail = true;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/channels/" + parent))
      return Response.json({ id: parent, type: 15, guild_id: guild });
    assert.equal(init.method, "POST");
    assert.ok(url.endsWith("/" + parent + "/threads"));
    if (++posts === 2 && fail) return new Response(null, { status: 503 });
    return Response.json({ id: game(posts + 1).threadId });
  });
  await assert.rejects(publishWeek(plan, "live", save));
  assert.ok(saved.every((r) => !r.pvpArchive));
  posts = 0;
  fail = false;
  saved.length = 0;
  assert.equal(await publishWeek(plan, "live", save), fresh.threadId);
  assert.ok(saved.slice(0, -1).every((r) => !r.pvpArchive));
  assert.deepEqual(saved.at(-1)?.pvpArchive?.pending, [old.threadId]);
  assert.equal(saved.at(-1)?.genesisPicks?.matchups.length, 3);
});
test("retry on a busy API, preserve unrelated season changes, and never re-close a resumed conversation", async (t) => {
  production();
  let room = queueArchive(season(old, fresh), [fresh.threadId], 0),
    writes = 0;
  const db = {
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      update(row: { season_data: SeasonData }) {
        room = row.season_data;
        return this;
      },
      async maybeSingle() {
        return {
          data: { season_data: room, updated_at: new Date().toISOString() },
        };
      },
    }),
  } as unknown as NonNullable<Parameters<typeof archivePending>[0]>;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/channels/" + parent))
      return Response.json({ id: parent, guild_id: guild });
    if (!init.method) return Response.json(channel);
    if (++writes === 1) return new Response(null, { status: 429 });
    room = { ...room, periodLabel: "Updated" };
    return Response.json({
      ...channel,
      thread_metadata: { archived: true, locked: false },
    });
  });
  await archivePending(db);
  assert.equal(archiveReport(room)?.pending, 1);
  assert.ok(room.pvpArchive);
  room.pvpArchive.retryAt = 0;
  await archivePending(db);
  assert.deepEqual(archiveReport(room), {
    archived: 1,
    pending: 0,
    skipped: 0,
  });
  assert.equal(room.periodLabel, "Updated");
  await archivePending(db);
  assert.equal(writes, 2);
});
