import { test } from "node:test";
import assert from "node:assert/strict";
import {
  profiles,
  memberChanges,
  sample,
  comparePosts,
  recent,
  publicEvent,
  validSettings,
  gameDay,
  defaults,
  day,
  type Post,
  type EventRow,
} from "../lib/discordActivity";
import { configure, empty, openJournal, seal } from "../lib/discordJournal";
import { announcement, deleted, readBans } from "../lib/discordMonitor";
const time = Date.now(),
  id = (offset: number) =>
    String(BigInt(time - 1420070400000 + offset) * BigInt(4194304));
const uid = id(-9000);
const post = (offset: number, content: string): Post => ({
  id: id(offset),
  type: 0,
  channel_id: gameDay,
  content,
  edited_timestamp: null,
  author: { username: "Coach", id: uid },
});
const settings = { ...defaults, announce: true };
const posts = [
  post(-1, "New"),
  post(-2, "Original"),
  post(-3, "Removed"),
  post(-4, "Old"),
  post(-5, "Aged out"),
];
test("captures last observed edit and missing ID, never page rollover or a baseline", () => {
  const old = sample(posts, time).out;
  const current = sample(
    [
      posts[0],
      {
        ...posts[1],
        content: "Edited",
        edited_timestamp: "2026-12-31T01:01:01Z",
      },
      posts[3],
    ],
    time,
  );
  assert.deepEqual(comparePosts([], current, settings, time), {
    events: [],
    missing: [],
  });
  const { events, missing } = comparePosts(old, current, settings, time);
  assert.deepEqual(
    events.map((e) => [e.kind, e.before, e.after]),
    [["edit", "Original", "Edited"]],
  );
  assert.deepEqual(
    missing.map((p) => p.body),
    ["Removed"],
  );
  assert.deepEqual(
    comparePosts(
      old,
      current,
      { ...settings, edit: false, delete: false },
      time,
    ),
    { events: [], missing: [] },
  );
  assert.deepEqual(comparePosts(current.out, current, settings, time), {
    events: [],
    missing: [],
  });
});
test("rejects empty, mixed or unordered pages and ignores bots, webhooks and stale messages", () => {
  assert.throws(() => sample([], time));
  assert.throws(() => sample([{ ...posts[0], channel_id: uid }], time));
  assert.throws(() => sample([...posts].reverse(), time));
  assert.equal(
    sample(
      [
        { ...posts[0], author: { ...posts[0].author, bot: true } },
        { ...posts[1], webhook_id: uid },
        post(-day - 12, "old"),
      ],
      time,
    ).out.length,
    0,
  );
});
test("only Discord Unknown Message confirms deletion", async () => {
  const token = process.env.DISCORD_BOT_TOKEN;
  process.env.DISCORD_BOT_TOKEN = "fixture";
  try {
    const p = sample(posts, time).out[0];
    const resp = (status: number, code: number) => async () =>
      Response.json({ code }, { status });
    assert.equal(await deleted(p, resp(404, 10008)), true);
    assert.equal(await deleted(p, resp(200, 0)), false);
    for (const status of [403, 404, 429, 500])
      await assert.rejects(deleted(p, resp(status, 10003)));
  } finally {
    if (token === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = token;
  }
});
test("member baseline, moves, nickname, avatar, vacancy and ban suppression", () => {
  const source = {
    user: { id: uid, username: "B" },
    nick: "A",
    roles: [id(-1)],
  };
  const a = profiles([source]),
    b = profiles([
      {
        ...source,
        nick: "B",
        user: { ...source.user, avatar: "a".repeat(32) },
        roles: [id(-2)],
      },
    ]);
  const labels = {
    teams: { [uid]: "Baylor" },
    roles: { [id(-1)]: "Colorado", [id(-2)]: "Baylor" },
  };
  const changes = (
    old: typeof a | undefined,
    next: typeof b,
    bans: Record<string, string> = {},
  ) => memberChanges(old, next, settings, bans, labels, time);
  assert.deepEqual(changes(undefined, a), []);
  assert.deepEqual(
    changes(a, b).map((e) => e.kind),
    ["nick", "avatar", "role"],
  );
  assert.equal(changes(a, b)[2].before, "Colorado");
  assert.equal(changes(a, {})[0].vacancy, true);
  assert.deepEqual(
    changes(a, {}, { [uid]: "B" }).map((e) => e.kind),
    ["ban"],
  );
  assert.equal(changes({}, b)[0].kind, "join");
  for (const e of [changes({}, b)[0], changes(b, {})[0]]) {
    assert.equal(announcement(e, settings).embeds[0].thumbnail?.url, b[uid].avatar);
    const other = { ...e, thumbnail: "https://example.com/picture.png" };
    assert.equal(announcement(other, settings).embeds[0].thumbnail, undefined);
  }
  assert.throws(() => profiles([]));
});
test("public bans require explicit opt-in and never include private details", () => {
  const e: EventRow = { kind: "ban", name: "Coach", uid, time,
    before: "secret reason", after: "private moderator", team: "hidden" };
  const enabled = { ...settings, publicBan: true };
  const payload = announcement(e, enabled);
  assert.equal(payload.embeds[0].description, "Coach was banned from the server.");
  assert.doesNotMatch(JSON.stringify(payload), /secret|private|hidden/);
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  for (const key of ["announce", "ban", "publicBan"] as const)
    assert.throws(() => announcement(e, { ...enabled, [key]: false }));
  for (const kind of ["edit", "delete", "role"] as const)
    assert.throws(() => announcement({ ...e, kind }, enabled));
  const state = empty();
  state.settings = enabled;
  state.pending = [e];
  configure(state, settings, false);
  assert.deepEqual(state.pending, []);
});
test("private records cannot enter an announcement", () => {
  const event: EventRow = { kind: "join", name: "A", uid, time };
  assert.equal(publicEvent(event, defaults), false);
  for (const kind of ["edit", "delete", "ban", "role"] as const)
    assert.throws(() =>
      announcement({ ...event, kind, before: "secret" }, settings),
    );
  assert.deepEqual(announcement(event, settings).allowed_mentions, {
    parse: [],
  });
  assert.equal(announcement(event, settings).flags, 4096);
  assert.equal(
    announcement(event, settings).nonce,
    announcement(event, settings).nonce,
  );
  assert.equal(validSettings({ ...settings, channel: "../other" }), false);
  assert.equal(validSettings({ ...settings, unexpected: true }), false);
  assert.equal(validSettings(settings), true);
});
test("encrypted journal binds version, clears baselines and limits retention", () => {
  const prev = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";
  try {
    const state = empty();
    state.posts = sample(posts, time).out;
    const row: EventRow = {
      kind: "delete",
      time,
      uid,
      name: "A",
      before: "sensitive message",
    };
    state.events = [row];
    const enc = seal(state, 5);
    assert.ok(!enc.includes(row.before!));
    assert.deepEqual(openJournal(enc, 5), state);
    const legacy = structuredClone(state);
    Reflect.deleteProperty(legacy.settings, "publicBan");
    assert.deepEqual(openJournal(seal(legacy, 4), 4), state);
    assert.throws(() => openJournal(enc, 6));
    assert.equal(recent([row], time + 7 * day).length, 0);
    assert.equal(recent(Array(210).fill(row), time).length, 200);
    configure(state, { ...settings, edit: false }, false);
    assert.equal(state.posts, undefined);
    configure(state, settings, true);
    assert.deepEqual(state.events, []);
  } finally {
    if (prev === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prev;
  }
});

import { notices, payload } from "../lib/roleAnnouncements";
test("school graphics only appear on a single verified school swap", () => {
  const change = { id: uid, added: [id(-1)], removed: [id(-2)] };
  const roles = [
    { id: id(-1), name: "Baylor" },
    { id: id(-2), name: "Colorado" },
  ];
  const embed = payload(notices([change], 1, roles)[0]).embeds[0];
  assert.equal(embed.title, "Coaching change");
  assert.match(embed.thumbnail?.url || "", /ncaa\/500\/\d+\.png$/);
  assert.equal(
    payload(notices([change, change], 1, roles)[0]).embeds[0].title,
    "Role update",
  );
});

import { compareBanList } from "../lib/discordMonitor";
test("ban list fallback baselines silently and reports only new member bans", () => {
  const a = { user: { id: uid, username: "Coach" } },
    b = { user: { id: id(-2), username: "B" } };
  const first = compareBanList(undefined, [a]);
  assert.deepEqual(first.found, {});
  const next = compareBanList(first.cursor, [a, b]);
  assert.deepEqual(next.found, { [b.user.id]: "B" });
  assert.deepEqual(compareBanList(next.cursor, [b]).found, {});
  assert.throws(() => compareBanList(first.cursor, Array(1000).fill(b)));
});

test("audit access recovery is verified and does not replay historical bans", async () => {
  const state = empty();
  state.banRetry = Date.now() + 900000;
  const audit = async (path: string) => {
    assert.match(path, /audit-logs\?action_type=22/);
    return {
      audit_log_entries: [{ id: id(-5), target_id: uid, action_type: 22 }],
      users: [{ id: uid, username: "Coach" }],
    };
  };
  assert.deepEqual(await readBans(state, audit), {});
  assert.equal(state.banStatus, "audit");
  assert.equal(state.banRetry, undefined);
  assert.equal(state.bans, id(-5));
  assert.deepEqual(await readBans(state, audit), {});
});

test("denied checks back off and retry without treating skipped calls as denials", async () => {
  const state = empty();
  let calls = 0;
  const blocked = async () => {
    calls++;
    throw Error("Role check failed 403");
  };
  await assert.rejects(readBans(state, blocked), /denied/);
  assert.equal(state.banStatus, "denied");
  assert.equal(calls, 2);
  await assert.rejects(readBans(state, blocked), /pending/);
  assert.equal(state.banStatus, "waiting");
  assert.equal(calls, 2);
  state.banRetry = Date.now() - 1;
  await readBans(state, async () => ({ audit_log_entries: [], users: [] }));
  assert.equal(state.banStatus, "audit");
  assert.equal(state.banRetry, undefined);
});
