import { walkthrough } from "../lib/onboardingPreview";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  active,
  admit,
  checkInvite,
  createInvite,
  hasClaim,
  hasSeat,
  openLedger,
  prepareCoach,
  requireRules,
  sendInvitation,
  validateProfile,
  type Invite,
  type Claim,
} from "../lib/onboarding";
import { eligibleSchools } from "../lib/onboardingTeams";
import type { SeasonData } from "../lib/season";
import { readProfile } from "../lib/contactEdits";
import type { adminDB } from "../lib/genesisStore";

process.env.GENESIS_CONTACT_KEY = "test-only";
const year = 2029,
  recipient = "123456789012345678",
  uid = "coach";
const options = {
  recipient,
  method: "invite",
  instructions: "Use a created coach",
  cap: 3.5,
};
const input = {
  name: "Coach Bear",
  discord: "cb",
  tag: "coach-123",
  dynastyName: "EA123",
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
  name: "Colorado",
  conference: "Big 12",
  stars: 3.5,
  overall: 86,
  offense: 88,
  defense: 84,
};
const now = Date.now();
function feed() {
  const period = { id: 3, season: year };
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
    standings: { ...base, data: rows },
    members: { ...base, data: [{ team_key: 6, user_id: 2, team_name: "SMU" }] },
  } as unknown as Parameters<typeof eligibleSchools>[1];
}
test("uses exact half-star cap, excludes CPU reservations, players, wagers, EA users, missing, duplicate and invalid ratings", () => {
  assert.deepEqual(
    eligibleSchools(room, feed(), 3.5, 123).map((s) => s.name),
    ["Colorado"],
  );
  assert.deepEqual(eligibleSchools(room, feed(), 3, 123), []);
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
  for (const k of Object.keys(input))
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
      list: async () => ({
        data: [...files.keys()]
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
  const settings = { cap: 3.5, method: "search", instructions: "" } as const;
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
    /contact field/,
  );
  await assert.rejects(
    () => run({ profile: { ...input, name: "Reserved Name" } }),
    /taken/,
  );
  await assert.rejects(() => run({ team: "Baylor" }), /Availability/);
  await assert.rejects(() => run({ stars: 4 }), /Availability/);
  await assert.rejects(() => run({ stage: "create", send: true }), /Restart/);
});
