import { notifyJoin } from "../lib/joinNotification";
import { walkthrough } from "../lib/onboardingPreview";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  active,
  admit,
  checkInvite,
  createInvite,
  replaceLockedInvite,
  hasClaim,
  hasSeat,
  openLedger,
  eligibilityStore,
  prepareCoach,
  requireRules,
  sendInvitation,
  validateProfile,
  type Invite,
  type Claim,
} from "../lib/onboarding";
import {
  defaultPrestigeCap,
  powerFourOnly,
  describeLimits,
  unrestricted,
  newCoachLimits,
  publicLimits,
} from "../lib/teamLimits";
import {
  confirmedSchool,
  eligibleSchools,
  readLimits,
} from "../lib/onboardingTeams";
import type { SeasonData } from "../lib/season";
import { readProfile } from "../lib/contactEdits";
import type { adminDB } from "../lib/genesisStore";

process.env.GENESIS_CONTACT_KEY = "test-only";
const year = 2029,
  recipient = "123456789012345678",
  uid = "coach";
const options = {
  recipient,
  limits: unrestricted,
  method: "invite",
  instructions: "Use a created coach",
  cap: 3.5,
};
const input = {
  name: "Coach Bear",
  discord: "cb",
  tag: "coach-123",

  platform: "Xbox",
  zone: "Pacific",
};
const room = {
  seasonYear: year,
  currentWeek: 3,
  players: [{ id: 1, name: "Current", team: "Baylor" }],
  readyPlayerIdsByWeek: {},
  cpuTerms: [{ team: "Houston", season: year, from: 1 }],
  genesisPicks: {
    matchups: [
      {
        seasonYear: year,
        status: "locked",
        homeTeam: "Auburn",
        awayTeam: "Baylor",
      },
    ],
  },
} as unknown as SeasonData;
const school = {
  pvps: [],
  name: "Colorado",
  conference: "Big 12",
  stars: 3.5,
  overall: 86,
  offense: 88,
  defense: 84,
};
const now = Date.now();
function feed() {
  const period = { id: 3, season: year, season_text: "Week 4" };
  const base = { league_id: 123, data_version: 1, period };
  const rows = [
    "Colorado",
    "Baylor",
    "Houston",
    "Auburn",
    "Oregon",
    "LSU",
    "SMU",
    "Kansas",
    "Kentucky",
    "Georgia",
    "Texas",
  ].map((name, k) => ({
    team_key: k,
    overall: 86,
    name,
    prestige_stars: k === 4 ? 4 : k === 7 ? undefined : k === 8 ? 3.1 : 3.5,
    user_controlled: k === 5,
    ...(k === 9 ? { team_key: 10 } : {}),
  }));
  return {
    league: {
      ...base,
      data: {
        current_period: period,
        league_id: 123,
        last_sync_at: new Date(now).toISOString(),
        last_sync_status: "success",
        status: "active",
      },
    },
    schedule: {
      ...base,
      season: year,
      data: [
        { key: 101, season: year, played: true, displayed_week: "Week 1" },
      ],
    },
    standings: { ...base, data: rows },
    members: { ...base, data: [{ team_key: 6, user_id: 2, team_name: "SMU" }] },
  } as unknown as Parameters<typeof eligibleSchools>[1];
}
test("uses exact half-star cap, excludes CPU reservations, players, wagers, EA users, missing, duplicate and invalid ratings", () => {
  assert.deepEqual(
    eligibleSchools(room, feed(), 3.5, 123).map((s) => s.name),
    ["Colorado"],
  );
  assert.equal(defaultPrestigeCap, 3);
  assert.match(describeLimits(defaultPrestigeCap, newCoachLimits), /≤ 3\.0 ★/);
  assert.deepEqual(eligibleSchools(room, feed(), defaultPrestigeCap, 123), []);
  assert.equal(eligibleSchools(room, feed(), 4, 123).length, 2);
  const changed = feed();
  changed.members.data_version++;
  assert.throws(() => eligibleSchools(room, changed, 4, 123));
  assert.throws(() => eligibleSchools(room, feed(), 4, 124));
  assert.throws(() => eligibleSchools(room, feed(), 4, 123, now + 86400001));
});
test("rejects wrong Discord, cross-account, revoked, prior-season and expired invitations", () => {
  const i = createInvite("owner", year, options);
  checkInvite(i, year, uid, recipient);
  assert.throws(() => checkInvite(i, year, uid, "0"));
  assert.throws(() =>
    checkInvite({ ...i, user: "other" }, year, uid, recipient),
  );
  assert.throws(() =>
    checkInvite({ ...i, revoked: now }, year, uid, recipient),
  );
  assert.throws(() => checkInvite(i, year + 1, uid, recipient));
  assert.throws(() =>
    checkInvite({ ...i, expires: now }, year, uid, recipient),
  );
  assert.throws(() => createInvite("owner", year, { ...options, cap: 3.6 }));
  assert.throws(() => requireRules(i, 1));
  i.accepted = { revision: 1, at: now };
  requireRules(i, 1);
  assert.throws(() => requireRules(i, 2));
});
test("validates all contact fields and preserves encrypted directory data, history and ratings", () => {
  const pc = validateProfile({ ...input, platform: "PC" }, room, []);
  assert.equal(pc.dynastyName, null);
  assert.equal(
    validateProfile({ ...input, discord: "" }, room, []).discord,
    null,
  );
  assert.equal(pc.platform, "PC");
  assert.equal(
    readProfile(prepareCoach(room, pc, school, "Genesis", []).room, 2).platform,
    "PC",
  );
  for (const k of Object.keys(input).filter((k) => k !== "discord"))
    assert.throws(() => validateProfile({ ...input, [k]: " " }, room, []));
  for (const changes of [
    { name: " CURRENT " },
    { name: "@everyone" },
    { platform: "Switch" },
    { role: "host" },
    { zone: "Invalid" },
  ])
    assert.throws(() => validateProfile({ ...input, ...changes }, room, []));
  const p = validateProfile(input, room, []);
  const next = prepareCoach(room, p, school, "Genesis", [
    { name: "Colorado", id: recipient },
  ]).room;
  assert.deepEqual(readProfile(next, 2), p);
  assert.equal(JSON.stringify(next).includes(input.tag), false);
  assert.equal(next.discordTeamRoleIds?.Colorado, recipient);
  assert.equal(next.players[1].overallRating, 86);
  assert.equal(next.coachEvents?.[0].action, "add");
  assert.throws(() =>
    prepareCoach(next, { ...p, name: "Other" }, school, "Genesis", []),
  );
  assert.equal(room.players.length, 1);
});
function fake(fail = false) {
  const files = new Map<string, string>(),
    claims: Claim[] = [];
  let current = room,
    version = "start";
  const storage = {
    getBucket: async () => ({ data: { public: false } }),
    from: () => ({
      list: async (prefix: string) => ({
        data: [...files.keys()]
          .filter((k) => k.startsWith(prefix + "/"))
          .sort()
          .reverse()
          .map((k) => ({ name: k.split("/").at(-1) })),
      }),
      download: async (k: string) => ({ data: new Blob([files.get(k)!]) }),
      upload: async (k: string, b: Buffer) => {
        if (files.has(k)) return { error: true };
        files.set(k, b.toString());
        return { error: null };
      },
    }),
  };
  const db = {
    storage,
    from: (table: string) =>
      table === "season_participants"
        ? {
            insert: async (c: Claim & { is_co_admin: boolean }) => {
              assert.equal(c.role, "participant");
              assert.equal(c.is_co_admin, false);
              if (!fail) claims.push(c);
              return { error: fail };
            },
            select: () => ({ eq: async () => ({ data: claims }) }),
          }
        : {
            update: (patch: {
              season_data: SeasonData;
              updated_at: string;
            }) => {
              let same = true;
              const q = {
                eq: (k: string, v: string) => {
                  if (k === "updated_at") same = v === version;
                  return q;
                },
                is: () => q,
                select: async () => {
                  if (!same) return { data: [] };
                  version = patch.updated_at;
                  current = patch.season_data;
                  return { data: [{ updated_at: version }] };
                },
              };
              return q;
            },
          },
  } as unknown as ReturnType<typeof adminDB>;
  return { db, files, claims, read: () => current };
}
async function fixture(fail = false) {
  const f = fake(fail),
    profile = validateProfile(input, room, []);
  const next = prepareCoach(room, profile, school, "Genesis", []);
  const i: Invite = {
    ...createInvite("owner", year, options),
    profile,
    user: uid,
    discord: recipient,
    pending: next.receipt,
  };
  const a = await openLedger(f.db),
    b = await openLedger(f.db);
  a.invites.push(i);
  b.invites.push({ ...i, user: "second" });
  const saves = await Promise.allSettled([a.save(), b.save()]);
  assert.equal(saves.filter((s) => s.status === "fulfilled").length, 1);
  assert.equal(
    [...f.files.values()].some(
      (v) => v.includes(i.token) || v.includes(input.name),
    ),
    false,
  );
  return { ...f, i, next };
}
test("concurrent claim has one winner, creates ordinary membership and records a single receipt", async () => {
  const { db, claims, read, i, next } = await fixture();
  await admit(db, i, room, "start", next.room);
  const saved = (await openLedger(db)).invites[0];
  assert.equal(active(saved, year), false);
  assert.equal(saved.pending, undefined);
  assert.ok(hasSeat(read(), saved, saved.joined!));
  assert.ok(hasClaim(claims, saved));
  assert.equal(hasClaim([...claims, ...claims], saved), false);
  await assert.rejects(() => admit(db, i, room, "start", next.room));
  assert.equal(claims.length, 1);
});
test("failed membership insert rolls back the exact roster version without consuming the invitation", async () => {
  const { db, read, i, next } = await fixture(true);
  await assert.rejects(() => admit(db, i, room, "start", next.room));
  assert.equal(read(), room);
  const saved = (await openLedger(db)).invites[0];
  assert.equal(saved.pending, undefined);
  assert.ok(active(saved, year));
  assert.equal(saved.joinNotice, undefined);
});
test("simulated Discord delivery verifies private recipient and suppresses mentions", async (t) => {
  process.env.DISCORD_BOT_TOKEN = "test";
  const i = createInvite("owner", year, options);
  let messages = 0,
    match = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (path: string, init: RequestInit) => {
      if (path.endsWith("@me/channels"))
        return Response.json({
          id: "555",
          type: 1,
          recipients: [{ id: match ? recipient : "0" }],
        });
      assert.ok(path.endsWith("/channels/555/messages"));
      const body = JSON.parse(String(init.body));
      assert.ok(body.content.includes("#invite=" + i.token));
      assert.equal(
        body.embeds[0].image.url,
        "https://genesiscfb.vercel.app/genesis-week.png",
      );
      assert.ok(!JSON.stringify(body.embeds).includes(i.token));
      assert.deepEqual(body.allowed_mentions.parse, []);
      messages++;
      return Response.json({});
    },
  );
  await assert.rejects(() => sendInvitation(i));
  match = true;
  await sendInvitation(i);
  assert.equal(messages, 1);
});

test("commissioner can walk through all player steps without reserving a school or issuing credentials", async () => {
  const before = structuredClone(room);
  let lookups = 0;
  const settings = {
    cap: 3.5,
    limits: unrestricted,
    method: "search",
    instructions: "Confirm your request.",
  } as const;
  const reads = {
    revision: async () => 4,
    edition: async (revision: number) => ({
      revision,
      articles: [
        { section: "Setup", label: "1", title: "Conduct", body: "Play fair." },
      ],
      published: new Date(now).toISOString(),
    }),
    claims: async () => [],
    programs: async () => {
      lookups++;
      return {
        schools: [school],
        synced: new Date(now).toISOString(),
        league: "Genesis Test",
      };
    },
  };
  const run = (stage: string, extra: object = {}) =>
    walkthrough(
      room,
      settings,
      { stage, revision: 4, accepted: true, ...extra },
      reads,
    );
  assert.equal((await run("rules")).step, "rules");
  assert.equal((await run("agree")).step, "profile");
  assert.equal((await run("profile", { profile: input })).step, "team");
  const outcome = await run("join", {
    team: school.name,
    stars: school.stars,
    overall: school.overall,
    pvps: school.pvps,
    profile: input,
  });
  assert.equal(outcome.step, "welcome");
  assert.ok("league" in outcome && outcome.league === "Genesis Test");
  assert.ok(
    "instructions" in outcome && outcome.instructions === settings.instructions,
  );
  assert.equal(lookups, 2);
  for (const field of ["id", "token", "link", "recipient", "user", "joined"])
    assert.equal(field in outcome, false);
  assert.deepEqual(room, before);
});

test("preview applies current rules, Contacts validation and school eligibility", async () => {
  const settings = {
    cap: 3.5,
    limits: unrestricted,
    method: "search",
    instructions: "",
  } as const;
  const reads = {
    revision: async () => 2,
    edition: async (revision: number) => ({
      revision,
      articles: [],
      published: new Date(now).toISOString(),
    }),
    claims: async () => [
      { player_name: "Reserved Name", user_id: "old", role: "participant" },
    ],
    programs: async () => ({
      schools: [school],
      synced: new Date(now).toISOString(),
      league: "Test",
    }),
  };
  const run = (extra: object) =>
    walkthrough(
      room,
      settings,
      {
        stage: "join",
        team: school.name,
        stars: school.stars,
        overall: school.overall,
        pvps: school.pvps,
        profile: input,
        revision: 2,
        accepted: true,
        ...extra,
      },
      reads,
    );
  assert.equal((await run({ revision: 1 })).step, "rules");
  await assert.rejects(() => run({ accepted: false }), /accept/);
  await assert.rejects(
    () => run({ profile: { ...input, tag: "" } }),
    /Enter your name, platform/,
  );
  await assert.rejects(
    () => run({ profile: { ...input, name: "Reserved Name" } }),
    /taken/,
  );
  await assert.rejects(() => run({ team: "Baylor" }), /Availability/);
  await assert.rejects(() => run({ stars: 4 }), /Availability/);
  await assert.rejects(() => run({ stage: "create", send: true }), /Restart/);
});

function seasonFeed() {
  const snap = feed();
  const sides = ["Colorado", "Baylor", "Houston", "LSU", "SMU", "Oregon"].map(
    (team, k) => ({ team, team_key: [0, 1, 2, 5, 6, 4][k] }),
  );
  const game = (
    key: number,
    week: number,
    home: number,
    away: number,
    played = false,
  ) => ({
    key,
    week: week + 1,
    displayed_week: "Week " + week,
    season: year,
    home: sides[home],
    away: sides[away],
    played,
  });
  const schedule = {
    ...snap.schedule,
    data: [
      game(1, 8, 1, 0),
      game(2, 0, 0, 1),
      game(3, 4, 0, 1),
      game(4, 5, 2, 0),
      game(5, 6, 3, 0),
      game(6, 7, 4, 0),
      game(1, 8, 1, 0),
      game(7, 9, 0, 1, true),
      { ...game(8, 10, 1, 0), season: year - 1 },
      { ...game(9, 11, 1, 0), displayed_week: "Bowl Week" },
      game(10, 12, 5, 1),
    ],
  };
  const members = {
    ...snap.members,
    data: sides.slice(1, 5).map((s, k) => ({
      team_name: s.team,
      team_key: s.team_key,
      user_id: k,
      user_name: k === 2 ? "pc-sync-01" : "Coach" + k,
    })),
  };
  return { ...snap, schedule, members } as unknown as ReturnType<typeof feed>;
}
const activeRoom = {
  ...room,
  players: [
    ...room.players,
    { id: 2, name: "CPU", team: "Houston" },
    { id: 3, name: "Sync", team: "LSU" },
  ],
};
test("counts unplayed current and future PvPs in display order and from the new coach's perspective", () => {
  const snap = seasonFeed();
  const list = eligibleSchools(activeRoom, snap, 3.5, 123, now, newCoachLimits);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].pvps, [
    { opponent: "Baylor", week: 4, home: true, current: true },
    { opponent: "Baylor", week: 8, home: false, current: false },
  ]);
  const selected = {
    team: "Colorado",
    stars: 3.5,
    overall: 86,
    pvps: list[0].pvps,
  };
  assert.equal(confirmedSchool(list, selected).name, "Colorado");
  snap.schedule.data[2].played = true;
  const updated = eligibleSchools(activeRoom, snap, 3.5, 123, now);
  assert.equal(updated[0].pvps.length, 1);
  assert.throws(() => confirmedSchool(updated, selected), /Availability/);
  assert.equal(
    eligibleSchools(activeRoom, snap, 3.5, 123, now, newCoachLimits).length,
    0,
  );
});
test("applies both PvP limits, OVR, prestige and manual exclusions together", () => {
  const pool = (extra: object) =>
    eligibleSchools(
      activeRoom,
      seasonFeed(),
      3.5,
      123,
      now,
      readLimits({ ...unrestricted, ...extra }),
    );
  assert.equal(pool({ minPvp: 2, maxPvp: 2, maxOverall: 86 }).length, 1);
  for (const filters of [
    { maxOverall: 85 },
    { minPvp: 3 },
    { maxPvp: 1 },
    { excluded: ["Colorado"] },
  ])
    assert.deepEqual(pool(filters), []);
  for (const filters of [
    { minPvp: -1 },
    { minPvp: 3, maxPvp: 2 },
    { maxOverall: 100 },
    { maxOverall: 79.3 },
    { excluded: ["Unknown"] },
    { excluded: "LSU" },
  ])
    assert.throws(() => pool(filters));
  assert.throws(() =>
    createInvite("owner", year, { ...options, limits: null }),
  );
  const i = createInvite("owner", year, {
    ...options,
    limits: { ...newCoachLimits, excluded: ["LSU", "LSU"] },
  });
  assert.deepEqual(i.limits?.excluded, ["LSU"]);
  assert.equal("excluded" in publicLimits(i.limits!), false);
});
test("rejects a changed season or mismatched schedule version", () => {
  const snap = seasonFeed();
  snap.schedule.data_version++;
  assert.throws(() => eligibleSchools(activeRoom, snap, 3.5, 123), /schedule/);
  snap.schedule.data_version--;
  snap.schedule.season--;
  assert.throws(() => eligibleSchools(activeRoom, snap, 3.5, 123), /schedule/);
});

test("conference filters use league realignment and combine with inclusive rating floors", () => {
  const get = (extra: object, season = room) =>
    eligibleSchools(
      season,
      feed(),
      4,
      123,
      now,
      readLimits({ ...unrestricted, ...extra }, 4),
    ).map((x) => x.name);
  const moved = { ...room, teamConferenceOverrides: { Colorado: "SEC" } };
  assert.deepEqual(
    get(
      {
        conferenceMode: "include",
        conferences: ["SEC"],
        minOverall: 86,
        minPrestige: 3.5,
      },
      moved,
    ),
    ["Colorado"],
  );
  assert.deepEqual(
    get({ conferenceMode: "exclude", conferences: ["SEC"] }, moved),
    ["Oregon"],
  );
  assert.deepEqual(get({ minPrestige: 4 }), ["Oregon"]);
  assert.deepEqual(get({ minOverall: 87 }), []);
  assert.deepEqual(
    get({
      conferenceMode: "include",
      conferences: ["Big 12", "Big Ten"],
      excluded: ["Oregon"],
    }),
    ["Colorado"],
  );
  for (const extra of [
    { minOverall: 85, maxOverall: 84 },
    { minOverall: 0 },
    { minPrestige: 4.5 },
    { minPrestige: 2.8 },
    { conferenceMode: "include", conferences: [] },
    { conferenceMode: "bad" },
    { conferences: ["unknown"] },
  ])
    assert.throws(() => get(extra));
  assert.throws(() =>
    createInvite("owner", year, {
      ...options,
      cap: 3,
      limits: { ...unrestricted, minPrestige: 3.5 },
    }),
  );
  const limits = readLimits({
    ...unrestricted,
    minPrestige: 2.5,
    minOverall: 78,
    conferenceMode: "include",
    conferences: ["ACC"],
  });
  assert.match(
    describeLimits(3, publicLimits(limits)),
    /2\.5–3\.0 ★ · ≥ 78 OVR · Only ACC/,
  );
});

test("Power 4 preserves ratings and exclusions and saved eligibility survives a new session", async () => {
  const { db } = fake();
  const limits = powerFourOnly({
    ...unrestricted,
    minOverall: 78,
    maxOverall: 89,
    minPvp: 3,
    maxPvp: 5,
    minPrestige: 2,
    excluded: ["Baylor"],
    conferenceMode: "exclude",
    conferences: ["SEC"],
  });
  assert.deepEqual(limits.conferences, ["ACC", "Big Ten", "Big 12", "SEC"]);
  assert.equal(limits.conferenceMode, "include");
  const store = await eligibilityStore(db, "owner");
  const settings = { cap: 4, limits };
  assert.equal(await store.save(0, settings), 1);
  const next = await eligibilityStore(db, "owner");
  assert.deepEqual(next.value, settings);
  assert.equal((await eligibilityStore(db, "other")).value, null);
  assert.equal(await next.save(1, settings), 1);
  await assert.rejects(next.save(0, settings));
  await assert.rejects(next.save(1, { ...settings, cap: 1 }));
  const original = createInvite("owner", year, { ...options, ...next.value });
  await next.save(1, { ...settings, cap: 3 });
  assert.equal((await eligibilityStore(db, "owner")).value?.cap, 3);
  assert.equal(original.cap, 4);
});

test("only the verified commissioner receives one DM per completed signup", async (t) => {
  process.env.DISCORD_BOT_TOKEN = "test";
  const { db, i, next } = await fixture();
  const ownerDiscord = "987654321012345678";
  const posted: { content: string; allowed_mentions: { parse: string[] } }[] =
    [];
  t.mock.method(
    globalThis,
    "fetch",
    async (path: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (path.endsWith("/users/@me/channels")) {
        assert.equal(body.recipient_id, ownerDiscord);
        return Response.json({
          id: "555",
          type: 1,
          recipients: [{ id: ownerDiscord }],
        });
      }
      assert.ok(path.endsWith("/channels/555/messages"));
      posted.push(body);
      return Response.json({ id: "123" });
    },
  );
  await notifyJoin(db);
  await admit(db, i, room, "start", next.room);
  const worker = {
    ...db,
    auth: {
      admin: { getUserById: async () => ({ data: { user: { id: i.owner } } }) },
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { user_id: i.owner } }),
          maybeSingle: async () => ({
            data:
              table === "discord_links"
                ? { discord_user_id: ownerDiscord }
                : null,
          }),
        }),
      }),
    }),
  } as unknown as typeof db;
  await Promise.all([notifyJoin(worker, i.id), notifyJoin(worker)]);
  await notifyJoin(worker);
  assert.equal(posted.length, 1);
  assert.ok(posted[0].content.includes(i.profile!.name));
  assert.ok(posted[0].content.includes(next.receipt.team));
  assert.ok(!posted[0].content.includes(i.token));
  assert.deepEqual(posted[0].allowed_mentions.parse, []);
  assert.ok((await openLedger(db)).invites[0].joinNotice?.sent);
});

test("only an unused targeted invitation can be reissued with new credentials and the same team limits", () => {
  const i = createInvite("owner", year, options);
  assert.throws(() => checkInvite(i, year, uid, undefined));
  assert.throws(() => replaceLockedInvite({ ...i, user: uid }, year));
  const open = replaceLockedInvite(i, year);
  assert.notEqual(i.token, open.token);
  assert.deepEqual(open.limits, i.limits);
  assert.equal(open.cap, i.cap);
  assert.equal(open.recipient, "");
  assert.throws(() => checkInvite(i, year, uid, recipient));
  checkInvite(open, year, uid, undefined);
  assert.throws(() => checkInvite(open, year, "", undefined));
  open.user = uid;
  assert.throws(() => checkInvite(open, year, "different", undefined));
});
