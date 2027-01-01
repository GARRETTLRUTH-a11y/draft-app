import { test } from "node:test";
import assert from "node:assert/strict";
import { initial, nickname, dueBrief, validOptions } from "../lib/botDesk";
import {
  newsItems,
  review,
  rulesAnswer,
  coachStats,
  briefing,
  nextGame,
} from "../lib/botLeague";
import { submitTicket, ticketView } from "../lib/botCommands";
import { pack, unpack, gate } from "../lib/botStore";
import { registerDesk } from "../lib/botRegistration";
import { botId, server } from "../lib/discordActivity";
import type { SeasonData, GenesisPickMatchup } from "../lib/season";
const now = Date.parse("2026-12-31T16:00:00Z"),
  hour = 3600000;
const game = {
  id: "g",
  awayTeam: "Baylor",
  homeTeam: "Oregon",
  createdAt: new Date(now - 40 * hour).toISOString(),
  status: "open",
  threadId: botId,
  seasonWeek: 9,
  seasonYear: 2029,
  awayLine: 10,
  displayLine: "Oregon -10",
} as GenesisPickMatchup;
const room = {
  players: [
    { id: 1, team: "Baylor", name: "One" },
    { id: 2, team: "Oregon", name: "Two" },
  ],
  currentWeek: 9,
  seasonYear: 2029,
  readyPlayerIdsByWeek: { 9: [1] },
  extensionRequests: [],
  advanceWindow: { exactAt: new Date(now - hour).toISOString() },
  genesisPicks: { matchups: [game] },
} as unknown as SeasonData;
test("briefing uses Eastern time across DST and only one key per day", () => {
  assert.equal(
    dueBrief(Date.parse("2026-12-31T13:00Z"), initial),
    "brief-2026-12-31"
  );
  assert.equal(
    dueBrief(Date.parse("2026-06-01T12:15Z"), initial),
    "brief-2026-06-01"
  );
  assert.equal(dueBrief(Date.parse("2026-06-01T13:00Z"), initial), "");
  const body = briefing(room, [], 2, 0);
  assert.match(body, /Waiting on RTA · Oregon/);
  assert.match(body, /2 open tickets/);
});
test("recommendation respects deadline, observed replies, absence and missing evidence", () => {
  const events = [
    { time: now - 30 * hour, side: 0, attempt: true },
    { time: now - 27 * hour, side: 0, attempt: true },
  ];
  assert.match(
    review(room, game, events, true, 24, now).note,
    /force win for Baylor/
  );
  assert.doesNotMatch(
    review(room, game, events.slice(0, 1), true, 24, now).note,
    /force win/
  );
  assert.doesNotMatch(
    review({ ...room, advanceWindow: null }, game, events, true, 24, now).note,
    /force win/
  );
  assert.match(review(room, game, events, false, 24, now).note, /Incomplete/);
  assert.match(review(room, game, [], true, 24, now).note, /fair sim/);
  assert.match(
    review(
      room,
      game,
      [...events, { time: now - hour, side: 1, attempt: false }],
      true,
      24,
      now
    ).note,
    /extension/
  );
  assert.match(
    review(
      {
        ...room,
        players: room.players.map((p) => ({ ...p, onVacation: true })),
      },
      game,
      events,
      true,
      24,
      now
    ).note,
    /absence/
  );
});
test("command responses match the week, normalized rules and named coach history", () => {
  assert.match(nextGame(room, "Baylor"), /Oregon -10/);
  assert.match(
    rulesAnswer(
      [{ section: "Play", label: "IV", title: "Fourth down", body: "Punt" }],
      "4th down"
    ),
    /Punt/
  );
  const r = structuredClone(room);
  r.genesisHistory = {
    games: [
      {
        id: "1",
        playerA: "Two",
        playerB: "One",
        teamA: "Ohio",
        teamB: "Auburn",
        gameType: "pvp",
        scoreA: 13,
        scoreB: 21,
      },
    ],
  } as SeasonData["genesisHistory"];
  assert.equal(coachStats(r, "One", "Two").record, "1–0");
  assert.equal(coachStats(r, "Two", "One").record, "0–1");
});
test("alerts combine upset and records, skipping duplicates and non-final games", () => {
  const old = Array.from({ length: 10 }, (_, i) => ({
    ...game,
    id: String(i),
    status: "settled" as const,
    seasonWeek: 8,
    finalAwayScore: 7,
    finalHomeScore: 14,
    settledAt: new Date(now - 1000 + i).toISOString(),
  }));
  const final = {
    ...game,
    status: "settled" as const,
    settledAt: new Date(now).toISOString(),
    finalAwayScore: 42,
    finalHomeScore: 10,
  };
  const matches = [
    ...old,
    game,
    final,
    final,
    { ...final, id: "void", status: "voided" as const },
  ];
  const news = newsItems(
    { ...room, genesisPicks: { matchups: matches } },
    initial
  );
  assert.equal(news.length, 1);
  assert.match(news[0].body, /underdog/);
  assert.match(news[0].body, /combined/);
});
test("ticket keys do not authorize a different reporter", () => {
  const c = { tickets: [], entries: [] } as import("../lib/botDesk").Cases;
  assert.ok(submitTicket(c, botId, server, "A", "sensitive", ""));
  assert.doesNotMatch(ticketView(c, server, server), /sensitive/);
  assert.equal(submitTicket(c, server, botId, "B", "bad", server), false);
  assert.equal(submitTicket(c, botId, server, "A", "duplicate", ""), false);
  assert.ok(submitTicket(c, botId, botId, "A", "reply", server));
  assert.match(ticketView(c, botId, server), /reply/);
  c.tickets[0].closed = true;
  assert.equal(submitTicket(c, botId, botId, "A", "late", server), false);
});
test("private case data is bound to its version and separate from preferences", () => {
  const prev = process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
    const b = pack("cases", 3, { value: "private-note" });
    assert.ok(!b.includes("private-note"));
    assert.equal(unpack("cases", 3, b).value, "private-note");
    assert.throws(() => unpack("cases", 2, b));
    assert.throws(() => unpack("settings", 3, b));
  } finally {
    if (prev === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prev;
  }
});
test("safe settings, nickname limits, and existing Discord controls", () => {
  assert.equal(validOptions(initial), true);
  assert.equal(validOptions({ ...initial, newsChannel: "other" }), false);
  assert.equal(validOptions({ ...initial, hour: 24 }), false);
  assert.equal(validOptions({ ...initial, extra: true }), false);
  assert.equal(initial.roles || initial.news || initial.nicknames, false);
  assert.equal(nickname("Baylor", "Garrett", "team-first"), "Baylor | Garrett");
  assert.ok(nickname("Baylor", "a".repeat(50), "coach-first").length <= 32);
  assert.equal(gate("kickoff", ""), "schedule");
  assert.equal(gate("", "genesis_final_score_modal:1"), "final");
  assert.equal(gate("", "genesis_pick:24"), "picks");
});
test("register five commands once, never replace unrelated commands", async () => {
  const a = process.env.DISCORD_APPLICATION_ID,
    t = process.env.DISCORD_BOT_TOKEN;
  try {
    process.env.DISCORD_APPLICATION_ID = botId;
    process.env.DISCORD_BOT_TOKEN = "dummy";
    const stored = [{ name: "stream", type: 1 }];
    const mock: typeof fetch = async (_, init) => {
      if (init?.method === "POST") stored.push(JSON.parse(String(init.body)));
      else assert.equal(init?.method, "GET");
      return Response.json(stored);
    };
    await registerDesk(server, mock);
    await registerDesk(server, mock);
    assert.deepEqual(
      stored.map((v) => v.name),
      ["stream", "profile", "h2h", "matchup", "rules", "report"]
    );
    await assert.rejects(registerDesk(botId, mock));
  } finally {
    if (a === undefined) delete process.env.DISCORD_APPLICATION_ID;
    else process.env.DISCORD_APPLICATION_ID = a;
    if (t === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = t;
  }
});

import {
  config,
  saveConfig,
  once,
  casebook,
  change,
  type DB,
} from "../lib/botStore";
test("unchanged preferences reuse ciphertext, stale saves fail, and two workers only deliver once", async () => {
  const saved = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "local-test";
  try {
    const blobs = new Map<string, Buffer>();
    let downloads = 0,
      sends = 0;
    const bucket = {
      list: async (folder: string) => ({
        data: Array.from(blobs.keys())
          .filter((k) => k.startsWith(folder + "/"))
          .sort()
          .reverse()
          .slice(0, 1)
          .map((k) => ({ name: k.split("/").at(-1) })),
      }),
      download: async (path: string) => {
        downloads++;
        return { data: { text: async () => blobs.get(path)!.toString() } };
      },
      upload: async (path: string, body: Buffer) => {
        if (blobs.has(path)) return { error: "duplicate" };
        blobs.set(path, body);
        return { error: null };
      },
      remove: async (paths: string[]) => {
        paths.forEach((p) => blobs.delete(p));
        return { error: null };
      },
    };
    const db = {
      storage: {
        getBucket: async () => ({ data: { public: false } }),
        from: () => bucket,
      },
    } as unknown as DB;
    assert.equal((await config(db)).version, 0);
    assert.ok(await saveConfig(db, 0, { ...initial, news: true }));
    assert.ok((await config(db)).newsSince > 0);
    assert.equal(await saveConfig(db, 0, initial), false);
    assert.equal(downloads, 0);
    const send = async () => {
      sends++;
    };
    await Promise.all([
      once(db, "brief-day", "Morning", send),
      once(db, "brief-day", "Morning", send),
    ]);
    assert.equal(sends, 1);
    await change(db, "cases", (book) =>
      submitTicket(book, botId, server, "Coach", "protected ticket", "")
    );
    assert.equal((await casebook(db)).tickets.length, 1);
    assert.ok(
      !Array.from(blobs.values()).some((x) =>
        x.toString().includes("protected ticket")
      )
    );
  } finally {
    if (saved === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = saved;
  }
});

test("hour-only Eastern deadlines cannot prompt an early sim on a UTC host", () => {
  for (const [date, utc] of [
    ["2026-12-31", "17"],
    ["2026-06-01", "16"],
  ]) {
    const r = { ...room, advanceWindow: { date, startHour: 10, endHour: 12 } };
    const t = Date.parse(date + "T" + utc + ":00:00Z");
    assert.equal(review(r, game, [], true, 24, t - 1).note, "Keep scheduling");
    assert.match(review(r, game, [], true, 24, t).note, /fair sim/);
  }
});
