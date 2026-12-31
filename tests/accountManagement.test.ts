import { test } from "node:test";
import assert from "node:assert/strict";
import {
  manageAccount,
  decodeCode,
  repairCode,
} from "../lib/accountManagement";
import { genesisRoom } from "../lib/genesisRelease";
process.env.GENESIS_CONTACT_KEY = "local-account-test";
const first = "11111111-1111-4111-a111-111111111111",
  second = "22222222-2222-4222-a222-222222222222",
  discord = "123456789012345678";
const login = (id: string, useDiscord: boolean) => ({
  id,
  email: "coach@example.org",
  email_confirmed_at: "2026-01-01",
  app_metadata: { providers: useDiscord ? ["discord"] : ["email"] },
  identities: useDiscord
    ? [
        {
          user_id: id,
          id: discord,
          provider: "discord",
          identity_data: { preferred_username: "CoachD" },
        },
      ]
    : [],
});
function fixture() {
  const ctx = {
    owner: "commissioner",
    year: 2029,
    players: [{ id: 12, name: "Alex", team: "Baylor" }],
    history: [{ season: 2028, wins: 9 }],
  };
  const users = [login(first, false), login(second, true)];
  const rows: Record<string, unknown>[] = [
    {
      season_id: genesisRoom,
      id: "stay",
      role: "participant",
      player_name: "Alex",
      user_id: first,
      is_co_admin: false,
    },
  ];
  const bots: Record<string, unknown>[] = [];
  const tables: Record<string, Record<string, unknown>[]> = {
    seasons: [],
    season_participants: rows,
    discord_links: bots,
  };
  const store = new Map<string, Buffer>();
  const db = {
    auth: {
      admin: {
        getUserById: async (id: string) => ({
          data: { user: users.find((u) => u.id === id) },
        }),
      },
    },
    storage: {
      getBucket: () => ({ data: { public: false } }),
      from: () => ({
        list: (path: string) => ({
          data: [...store.keys()]
            .filter((k) => k.startsWith(path + "/"))
            .sort()
            .reverse()
            .map((k) => ({ name: k.split("/").pop() })),
        }),
        download: (path: string) => ({
          data: { text: async () => store.get(path)?.toString() },
        }),
        upload: (path: string, body: Buffer) =>
          store.has(path) ? { error: true } : { error: !store.set(path, body) },
      }),
    },
    from: (name: string) => {
      const list = tables[name];
      let result = list.slice();
      let add: Record<string, unknown> | undefined,
        update: Record<string, unknown> | undefined,
        remove = false;
      const q = {
        select: () => q,
        limit: () => q,
        eq: (k: string, v: unknown) => {
          result = result.filter((r) => r[k] === v);
          return q;
        },
        neq: (k: string, v: unknown) => {
          result = result.filter((r) => r[k] !== v);
          return q;
        },
        in: (k: string, vs: unknown[]) => {
          result = result.filter((r) => vs.includes(r[k]));
          return q;
        },
        match: (filters: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(filters)) q.eq(k, v);
          return q;
        },
        insert: (data: Record<string, unknown>) => {
          add = data;
          return q;
        },
        update: (data: Record<string, unknown>) => {
          update = data;
          return q;
        },
        delete: () => {
          remove = true;
          return q;
        },
        maybeSingle: () => {
          if (add) {
            list.push(add);
            return { data: add };
          }
          if (result.length > 1) throw Error("ambiguous");
          if (result[0] && update) Object.assign(result[0], update);
          if (result[0] && remove) list.splice(list.indexOf(result[0]), 1);
          return { data: result[0] || null };
        },
        then: (resolve: (v: unknown) => void) => resolve({ data: result }),
      };
      return q;
    },
  };
  const run = (kind: string, proof?: string, code = repairCode(second)) =>
    manageAccount(db as never, ctx, {
      action: kind === "list" ? "list" : proof ? "apply" : "preview",
      kind,
      code,
      proof,
      player: 12,
    });
  const review = async (kind: string, code?: string) => {
    const data = await run(kind, undefined, code);
    assert("proof" in data);
    return data.proof;
  };
  return { ctx, rows, bots, users, store, run, review };
}
test("repair codes are time-limited and cannot be edited", () => {
  const token = repairCode(first, 1000000);
  assert.equal(decodeCode(token, 1100000).uid, first);
  assert.throws(() => decodeCode(token, 1600000));
  assert.throws(() =>
    decodeCode(token.slice(0, -1) + (token.endsWith("x") ? "y" : "x"), 1100000),
  );
});
test("verified duplicate moves only the participant pointer once", async () => {
  const { ctx, rows, run, review, store } = fixture();
  const before = structuredClone(ctx),
    seat = { ...rows[0] },
    code = repairCode(second);
  const proof = await review("move", code);
  assert.deepEqual(rows, [seat]);
  assert.equal(store.size, 0);
  await run("move", proof, code);
  assert.deepEqual(ctx, before);
  assert.deepEqual(rows, [{ ...seat, user_id: second }]);
  assert(!JSON.stringify(await run("list")).includes("coach@example.org"));
  assert(!JSON.stringify(await run("list")).includes(second));
  await assert.rejects(run("move", proof, code), /used/);
});
test("Staff, owner, occupied and ambiguous seats are protected", async () => {
  const { ctx, rows, review } = fixture();
  rows[0].is_co_admin = true;
  await assert.rejects(review("move"), /cannot/);
  rows[0].is_co_admin = false;
  ctx.owner = first;
  await assert.rejects(review("move"), /cannot/);
  ctx.owner = "owner";
  rows.push({ ...rows[0], user_id: second, player_name: "Other" });
  await assert.rejects(review("move"), /already/);
  rows[1].player_name = "Alex";
  await assert.rejects(review("move"), /cannot/);
});
test("stale confirmations are rejected even when the coach ID stays the same", async () => {
  const { ctx, run, review, rows } = fixture(),
    code = repairCode(second);
  const proof = await review("move", code);
  ctx.players[0].team = "Clemson";
  await assert.rejects(run("move", proof, code), /changed/);
  assert.equal(rows[0].user_id, first);
});
test("only verified Discord links can be paired, replaced and disconnected", async () => {
  const { rows, bots, run, review } = fixture();
  await assert.rejects(review("sync"), /verified/);
  rows[0].user_id = second;
  await run("sync", await review("sync"));
  assert.equal(bots[0].discord_user_id, discord);
  bots[0].discord_user_id = "123456789012345679";
  await run("sync", await review("sync"));
  assert.equal(bots[0].discord_user_id, discord);
  await run("unlink", await review("unlink"));
  assert.equal(bots.length, 0);
  assert.equal(rows[0].user_id, second);
});
test("a stale bot mapping on an unused duplicate can move but another league blocks it", async () => {
  const { rows, bots, run, review } = fixture();
  rows[0].user_id = second;
  bots.push({ id: "pair", user_id: first, discord_user_id: discord });
  rows.push({ ...rows[0], user_id: first, season_id: "other" });
  await assert.rejects(review("sync"), /another league/);
  rows.pop();
  await run("sync", await review("sync"));
  assert.equal(bots.length, 1);
  assert.equal(bots[0].user_id, second);
});
test("unclaimed seats accept a confirmed account with no privileges", async () => {
  const { rows, run, review } = fixture(),
    code = repairCode(second);
  rows.pop();
  await run("move", await review("move", code), code);
  assert.equal(rows[0].user_id, second);
  assert.equal(rows[0].is_co_admin, false);
});
