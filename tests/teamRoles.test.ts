import test from "node:test";
import assert from "node:assert/strict";
import { GENESIS_ROLE_ID } from "../lib/discordPvpThreads";
import { directory, lookup, type Role, type Member } from "../lib/teamRoles";
import { stage, seats, type Seat } from "../lib/roleTracker";
import { schoolRole } from "../lib/schoolRoles";
import { applyTeam, auditMembers, memberReader } from "../lib/roleSync";
import type { SeasonData } from "../lib/season";
const guild = "110000000000000001",
  bot = "110000000000000002",
  user = "110000000000000003";
function role(name: string, index: number, permissions = "0"): Role {
  return {
    id: "12000000000000000" + index,
    position: index,
    managed: false,
    name,
    permissions,
  };
}
const a = role("Baylor", 1),
  b = role("LSU", 2),
  c = role("Colorado", 3),
  staff = role("Staff", 8, "8"),
  botRole = role("Bot", 6, String(2 ** 28));
const base = [
  { ...role("@everyone", 0), id: guild },
  { ...role("Genesis", 5), id: GENESIS_ROLE_ID },
  a,
  b,
  c,
  botRole,
  staff,
];
const d = directory(
  guild,
  base,
  { user: { id: bot, bot: true }, roles: [botRole.id] },
  bot,
);
const seat: Seat = { team: "Baylor", uid: "one", player: 1, discord: user };
const room = {
  seasonYear: 2029,
  players: [{ id: 1, team: "Baylor", name: "A" }],
  discordTeamRoleIds: { Baylor: a.id, LSU: b.id },
} as unknown as SeasonData;
const start = stage(room, seat, undefined, true);
const move = stage(room, { ...seat, team: "LSU" }, start, false);
test("sweep leaves existing coaches alone, tracks either linking order and retains prior teams until cleanup", () => {
  assert.equal(start.status, "baseline");
  assert.equal(stage(room, seat, start, false), start);
  const waiting = stage(
    room,
    { ...seat, discord: undefined },
    undefined,
    false,
  );
  assert.equal(waiting.status, "waiting");
  assert.equal(stage(room, seat, waiting, false).status, "queued");
  assert.equal(stage(room, seat, undefined, false).status, "queued");
  assert.equal(stage(room, seat, start, false, true).status, "queued");
  assert.deepEqual(move.old, ["Baylor"]);
  const second = stage(room, { ...seat, team: "Colorado" }, move, false);
  assert.deepEqual(second.old, ["Baylor", "LSU"]);
  assert.deepEqual(stage(room, seat, second, false).old, ["LSU", "Colorado"]);
  assert.deepEqual(
    stage(room, { ...seat, uid: "someone else" }, second, false).old,
    [],
  );
  assert.deepEqual(
    stage(room, { ...seat, discord: "110000000000000004" }, second, false).old,
    [],
  );
  const event = {
    player: 1,
    action: "move",
    from: "LSU",
    to: "Baylor",
    syncRole: true,
    at: "now",
  };
  const early = stage(
    { ...room, coachEvents: [event] } as SeasonData,
    seat,
    undefined,
    true,
  );
  assert.equal(early.status, "queued");
  assert.deepEqual(early.old, ["LSU"]);
});
test("only unique roster claims and matching Discord IDs are candidates", () => {
  const people = [{ user_id: "one", player_name: "A" }],
    links = [{ user_id: "one", discord_user_id: user }];
  assert.deepEqual(seats(room, people, links), [seat]);
  assert.deepEqual(seats(room, [...people, ...people], links), []);
  assert.deepEqual(seats(room, people, [...links, ...links]), []);
  assert.deepEqual(
    seats(room, people, [...links, { user_id: "two", discord_user_id: user }]),
    [],
  );
  assert.deepEqual(
    seats(room, people, [{ ...links[0], discord_user_id: "text" }]),
    [],
  );
  assert.deepEqual(
    seats(
      { ...room, players: [...room.players, ...room.players] },
      people,
      links,
    ),
    [],
  );
});
test("refuse league-wide, managed, shared, elevated, mismatched or missing roles and enforce hierarchy", () => {
  assert.equal(d.manage, true);
  assert.equal(lookup(room, "Colorado", d).role?.id, c.id);
  assert.equal(lookup(room, "Oregon", d).issue, "missing");
  for (const id of [staff.id, guild, GENESIS_ROLE_ID, b.id, "invalid"])
    assert.ok(
      lookup({ discordTeamRoleIds: { Baylor: id } }, "Baylor", d).issue,
    );
  for (const extra of [
    { managed: true },
    { permissions: "8" },
    { permissions: "268435456" },
    { position: 7 },
    { tags: {} },
  ])
    assert.ok(
      lookup(room, "Baylor", { ...d, roles: [{ ...a, ...extra }] }).issue,
    );
  assert.equal(
    lookup(room, "LSU", { ...d, manage: false }).issue,
    "permission",
  );
  assert.equal(
    lookup({ discordTeamRoleIds: { Baylor: a.id, LSU: a.id } }, "Baylor", d)
      .issue,
    "mapping",
  );
  assert.equal(
    lookup({}, "Baylor", { ...d, roles: [a, { ...a, id: c.id }] }).issue,
    "mapping",
  );
});
function simulated() {
  const roles = new Set([staff.id, a.id, GENESIS_ROLE_ID, c.id]);
  const requests: string[] = [];
  const io = {
    current: async () => true,
    member: async (): Promise<Member | null> => ({
      user: { id: user },
      roles: [...roles],
    }),
    edit: async (id: string, method: "PUT" | "DELETE") => {
      requests.push(method + " " + id);
      if (method === "PUT") roles.add(id);
      else roles.delete(id);
    },
  };
  return { io, requests, roles };
}
test("assign new role, confirm it, then remove only the old role. Retries do not repeat writes", async () => {
  const { io, requests, roles } = simulated();
  assert.equal(await applyTeam(room, move, d, io), "assigned");
  assert.deepEqual(requests, ["PUT " + b.id, "DELETE " + a.id]);
  assert.deepEqual([...roles], [staff.id, GENESIS_ROLE_ID, c.id, b.id]);
  await applyTeam(room, move, d, io);
  assert.equal(requests.length, 2);
});
test("waiting, stale and failed assignments cannot strip a coach's old role", async () => {
  const { io, roles, requests } = simulated();
  assert.equal(
    await applyTeam(room, move, d, { ...io, member: async () => null }),
    "member",
  );
  assert.equal(
    await applyTeam(room, move, d, { ...io, current: async () => false }),
    "retry",
  );
  assert.equal(
    await applyTeam(room, move, { ...d, manage: false }, io),
    "permission",
  );
  assert.equal(
    await applyTeam(room, move, d, { ...io, edit: async () => {} }),
    "retry",
  );
  assert.equal(requests.length, 0);
  let changes = 0;
  assert.equal(
    await applyTeam(room, move, d, {
      ...io,
      current: async () => ++changes === 1,
    }),
    "retry",
  );
  assert.ok(roles.has(a.id));
  assert.equal(await applyTeam(room, move, d, io), "assigned");
  assert.equal(requests.length, 2);
});
test("create only a missing school role for a verified server member, with zero additional permissions", async () => {
  const job = stage(room, { ...seat, team: "Oregon" }, start, false),
    oregon = role("Oregon", 4);
  const fresh = { ...d },
    { io, roles } = simulated();
  let creates = 0;
  const create = async () => {
    creates++;
    return { ...fresh, roles: [...fresh.roles, oregon] };
  };
  assert.deepEqual(schoolRole("Oregon"), {
    name: "Oregon",
    colors: {
      primary_color: 0x154733,
      secondary_color: null,
      tertiary_color: null,
    },
    permissions: "0",
    mentionable: true,
    hoist: false,
  });
  await applyTeam(room, job, fresh, {
    ...io,
    member: async () => null,
    create,
  });
  await applyTeam(room, job, fresh, {
    ...io,
    current: async () => false,
    create,
  });
  await applyTeam(room, job, { ...fresh, manage: false }, { ...io, create });
  await applyTeam(
    { ...room, discordTeamRoleIds: { Oregon: "bad" } },
    job,
    fresh,
    { ...io, create },
  );
  assert.equal(creates, 0);
  assert.equal(
    await applyTeam(room, job, fresh, { ...io, create }),
    "assigned",
  );
  assert.ok(roles.has(oregon.id));
  assert.equal(
    await applyTeam(room, job, fresh, { ...io, create }),
    "assigned",
  );
  assert.equal(creates, 1);
});
test("school abbreviations need an explicit team mapping and pass the same role checks", () => {
  const vt = role("VA Tech", 1),
    gt = role("GT", 2);
  const fixture = { ...d, roles: [vt, gt] };
  const map = {
    discordTeamRoleIds: { "Virginia Tech": vt.id, "Georgia Tech": gt.id },
  };
  assert.equal(lookup(map, "Virginia Tech", fixture).role?.id, vt.id);
  assert.equal(lookup(map, "Georgia Tech", fixture).role?.id, gt.id);
  assert.equal(lookup({}, "Virginia Tech", fixture).issue, "missing");
  assert.equal(
    lookup(map, "Georgia Tech", {
      ...fixture,
      roles: [{ ...gt, permissions: "8" }],
    }).issue,
    "protected",
  );
});
test("ordinary shared server defaults do not obscure additional team permissions", () => {
  const permissions = String(BigInt(1) << BigInt(50));
  const fixture = {
    ...d,
    roles: [
      { ...a, permissions },
      { ...base[0], permissions },
    ],
  };
  assert.equal(lookup(room, "Baylor", fixture).issue, undefined);
  fixture.roles[1].permissions = "0";
  assert.match(
    lookup(room, "Baylor", fixture).detail ?? "",
    /Use External Apps/,
  );
  fixture.roles[1].permissions = fixture.roles[0].permissions = "8";
  assert.match(lookup(room, "Baylor", fixture).detail ?? "", /Administrator/);
});
test("Discord membership check reads only linked members and distinguishes protected from missing", async () => {
  const active = [
    seat,
    { ...seat, team: "LSU", player: 2, discord: "110000000000000004" },
    { ...seat, player: 3, discord: undefined },
  ];
  const checks = await auditMembers(
    room,
    active,
    {
      ...d,
      roles: d.roles.map((r) =>
        r.id === a.id ? { ...r, permissions: "8" } : r,
      ),
    },
    async (id, uid) => {
      assert.equal(id, guild);
      return { user: { id: uid }, roles: [a.id] };
    },
  );
  assert.deepEqual(
    [...checks],
    [
      [1, "Role confirmed"],
      [2, "Role missing on member"],
    ],
  );
});
test("member checker pauses for Discord limits and retries the same coach", async (t) => {
  const waits: number[] = [],
    ids: string[] = [];
  process.env.DISCORD_BOT_TOKEN = "test-only";
  const read = memberReader(async (ms) => {
    waits.push(ms);
  });
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const id = url.split("/").at(-1)!;
    ids.push(id);
    if (ids.length === 1)
      return Response.json({ retry_after: 2 }, { status: 429 });
    return Response.json(
      { user: { id }, roles: [a.id] },
      {
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset-after": "3",
        },
      },
    );
  });
  assert.equal((await read(guild, user))?.roles[0], a.id);
  await read(guild, bot);
  assert.deepEqual(ids, [user, user, bot]);
  assert.ok(waits[0] >= 2000 && waits[1] >= 3000);
});

import { authorizedStyle, inspectStyle, patchStyle } from "../lib/roleStyle";
test("school style changes use exact college roles and preserve unrelated flags", () => {
  const extras = 2 ** 17 + 2 ** 43 + 2 ** 44;
  for (const name of ["Georgia Tech", "Virginia Tech", "Baylor"]) {
    const r = role(name, 2, String(extras + 1024));
    const row = inspectStyle(r, d, false)!;
    assert.equal(row.patch.permissions, name === "Baylor" ? undefined : "1024");
    assert.equal(inspectStyle(r, d, true)?.patch.permissions, "1024");
    assert.equal(row.patch.mentionable, true);
    assert.equal(row.patch.hoist, false);
    const changed = { ...r, ...row.patch, icon: "verified" };
    assert.ok(
      inspectStyle(changed, d, false, { school: name, icon: "verified" })?.done,
    );
    assert.ok(
      !inspectStyle(changed, d, false, { school: name, icon: "old" })?.done,
    );
  }
  for (const r of [
    staff,
    role("Colts", 2),
    role("new role", 2),
    { ...a, id: GENESIS_ROLE_ID },
    { ...a, id: guild },
  ])
    assert.equal(inspectStyle(r, d, true), undefined);
  for (const r of [
    { ...a, permissions: "8" },
    { ...a, managed: true },
    { ...a, position: d.top },
  ])
    assert.ok(inspectStyle(r, d, true)?.blocked.length);
});
test("legacy labels resolve uniquely and duplicate Tennessee stays ambiguous", () => {
  const rows = [
    role("Tennessee", 2),
    role("Tennessee", 3),
    role("U of Ohio", 1),
    role("JMU", 4),
  ];
  const server = { ...d, roles: rows };
  assert.equal(lookup({}, "Tennessee", server).issue, "mapping");
  assert.equal(lookup({}, "Ohio", server).role?.id, rows[2].id);
  assert.equal(lookup({}, "James Madison", server).role?.id, rows[3].id);
  assert.deepEqual(
    rows.map((r) => inspectStyle(r, d, false)?.school),
    ["Tennessee", "Tennessee", "Ohio", "James Madison"],
  );
});
test("patch is limited to approved fields and pauses on rate limit", async (t) => {
  process.env.DISCORD_BOT_TOKEN = "test-only";
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      assert.ok(url.endsWith("/roles/" + a.id));
      assert.equal(options.method, "PATCH");
      assert.deepEqual(Object.keys(JSON.parse(String(options.body))).sort(), [
        "colors",
        "hoist",
        "icon",
        "mentionable",
      ]);
      return Response.json({ retry_after: 2 }, { status: 429 });
    },
  );
  const row = inspectStyle(a, d, false)!;
  await assert.rejects(patchStyle(guild, row));
  assert.ok((await patchStyle(guild, row, "test")).delay >= 2000);
});
test("artwork, ordinary cleanup and legacy staff cleanup are independent", async (t) => {
  const r = { ...role("Colorado State", 2, String(1024 + 2 ** 17 + 2 ** 28)) };
  const basic = inspectStyle(r, d, true)!;
  assert.equal(basic.patch.permissions, String(1024 + 2 ** 28));
  assert.ok(basic.staffFlags.length);
  assert.equal(
    lookup({}, "Colorado State", { ...d, roles: [r] }).issue,
    "protected",
  );
  const remove = inspectStyle(r, d, true, undefined, true)!;
  assert.equal(remove.patch.permissions, "1024");
  assert.ok(
    inspectStyle({ ...r, name: "Texas" }, d, true, undefined, true)?.blocked
      .length,
  );
  const saved = {
    ...r,
    colors: basic.patch.colors,
    mentionable: true,
    hoist: false,
    icon: "school",
  };
  let n = 0;
  t.mock.method(globalThis, "fetch", async (_: string, o: RequestInit) => {
    const payload = JSON.parse(String(o.body));
    if (n++ === 0) {
      assert.ok(!("permissions" in payload));
      return Response.json(saved);
    }
    assert.deepEqual(payload, { permissions: "1024" });
    return Response.json({ ...saved, permissions: "1024" });
  });
  const first = await patchStyle(guild, remove, "test");
  assert.ok(first.receipt);
  const second = inspectStyle(
    saved,
    { ...d, botPermissions: "8" },
    true,
    first.receipt,
    true,
  )!;
  assert.ok((await patchStyle(guild, second)).receipt);
  assert.equal(n, 2);
});

test("only clear available permissions and keep inaccessible flags protected", async () => {
  const bits = 2 ** 17 + 2 ** 43 + 2 ** 44 + 1024;
  const server = { ...d, botPermissions: String(2 ** 17 + 2 ** 28) };
  const r = {
    ...role("Virginia Tech", 2, String(bits)),
    colors: schoolRole("Virginia Tech").colors,
    icon: "logo",
    hoist: false,
    mentionable: true,
  };
  const receipt = { school: r.name, icon: "logo" };
  const row = inspectStyle(r, server, true, receipt)!;
  await assert.rejects(patchStyle(guild, row));
  const approved = authorizedStyle(row);
  assert.equal(approved.patch.permissions, String(bits - 2 ** 17));
  const next = { ...r, permissions: approved.patch.permissions! };
  assert.equal(
    lookup({}, r.name, { ...server, roles: [next] }).issue,
    "protected",
  );
  const pending = inspectStyle(next, server, true, receipt)!;
  assert.equal(authorizedStyle(pending).patch.permissions, undefined);
  assert.equal(pending.done, false);
});
