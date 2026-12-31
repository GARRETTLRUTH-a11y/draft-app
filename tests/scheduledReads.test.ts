import test from "node:test";
import assert from "node:assert/strict";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { genesisRoom } from "../lib/genesisRelease";
import { readWagerRoom } from "../lib/wagerStore";
import {
  IdleQueue,
  reminderRows,
  scheduledClient,
} from "../lib/scheduledReads";
import { scheduledSeats } from "../lib/roleTracker";
import { verifyVault } from "../lib/genesisStore";
import { deliveryClock } from "../lib/filmStorage";
import { notifyJoin } from "../lib/joinNotification";
import type { SeasonData } from "../lib/season";
import { readFileSync } from "node:fs";

function client(read: (url: URL) => Response) {
  return createClient("https://fixture.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => read(new URL(String(input))) },
  });
}

test("the live watcher stays on a one-minute schedule", () => {
  const { schedules } = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.equal(schedules["genesis-pvp-watch"].schedule, "* * * * *");
  assert.equal(
    schedules["genesis-pvp-watch"].path,
    "/api/genesis/pvp/scheduled",
  );
});

test("a warm worker detects a changed game on the same tick, never reuses deleted or failed reads", async () => {
  let calls = 0,
    full = 0,
    version = "a",
    failed = false;
  const read = (url: URL) => {
    calls++;
    assert.equal(url.searchParams.get("id"), "eq." + genesisRoom);
    if (failed)
      return Response.json({ message: "Unavailable" }, { status: 400 });
    if (!version) return Response.json([]);
    const payload = url.searchParams.get("select")!.includes("season_data");
    if (payload) full++;
    return Response.json([
      {
        updated_at: version,
        user_id: "owner",
        ...(payload && {
          season_data: { currentWeek: version === "a" ? 1 : 2 },
        }),
      },
    ]);
  };
  const db = scheduledClient(client(read));
  const [a, b] = await Promise.all([readWagerRoom(db), readWagerRoom(db)]);
  assert.equal(calls, 1);
  a!.season_data.currentWeek = 9;
  assert.equal(b!.season_data.currentWeek, 1);
  for (let i = 0; i < 10; i++)
    assert.equal((await readWagerRoom(db))?.season_data.currentWeek, 1);
  assert.equal(calls, 11);
  assert.equal(full, 1);
  version = "b";
  assert.equal((await readWagerRoom(db))?.season_data.currentWeek, 2);
  assert.equal(full, 2);
  await readWagerRoom(client(read));
  assert.equal(full, 3, "interactive access always fetches the live row");
  failed = true;
  assert.equal(await readWagerRoom(db), null);
  failed = false;
  version = "";
  assert.equal(await readWagerRoom(db), null);
});

test("reminders still evaluate unchanged rooms, with fresh data for changed or added rooms", async () => {
  const versions: Record<string, string> = { roomOne: "start", roomTwo: "2" };
  const fetches: string[] = [];
  const db = client((url) => {
    const index = url.searchParams.get("select") === "id,updated_at";
    if (index)
      assert.match(url.searchParams.get("or")!, /reminders.*genesisPicks/);
    const rows = Object.entries(versions).filter(
      ([id]) => index || url.searchParams.get("id")?.includes(id),
    );
    return Response.json(
      rows.map(([id, updated_at]) => {
        if (index) return { id, updated_at };
        fetches.push(id);
        return {
          id,
          updated_at,
          season_data: { reminders: [{ time: updated_at }] },
        };
      }),
    );
  });
  assert.equal((await reminderRows(db)).length, 2);
  assert.equal((await reminderRows(db)).length, 2);
  versions.roomOne = "changed";
  delete versions.roomTwo;
  versions.roomThree = "added";
  const next = await reminderRows(db);
  assert.deepEqual(
    next.map((r) => r.season_data.reminders?.[0].time),
    ["changed", "added"],
  );
  assert.deepEqual(fetches, ["roomOne", "roomTwo", "roomOne", "roomThree"]);
});

test("unchanged queue wakes for retries, forced assignments, relinks and storage errors", async (t) => {
  const idle = new IdleQueue();
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  const version = async () => 3;
  assert.equal(await idle.unchanged("a", version), false);
  idle.idle("a", 3, 2000);
  assert.equal(await idle.unchanged("a", version), true);
  assert.equal(await idle.unchanged("b", version), false);
  assert.equal(await idle.unchanged("a", async () => 4), false);
  assert.equal(
    await idle.unchanged("a", async () => {
      throw Error();
    }),
    false,
  );
  now = 2000;
  assert.equal(await idle.unchanged("a", version), false);
});

test("same-size Discord relinks, team moves and account changes refresh role candidates", async () => {
  let uid = "first",
    discord = "110000000000000001";
  const room = {
    players: [{ id: 1, name: "Coach", team: "Baylor" }],
  } as SeasonData;
  const db = client((url) => {
    if (url.pathname.endsWith("/season_participants")) {
      assert.equal(url.searchParams.get("select"), "u:user_id,n:player_name");
      return Response.json([{ u: uid, n: "Coach" }]);
    }
    assert.equal(url.searchParams.get("select"), "u:user_id,d:discord_user_id");
    return Response.json(discord ? [{ u: uid, d: discord }] : []);
  });
  const first = await scheduledSeats(db, room);
  first.claims[0].uid = "untrusted";
  assert.equal((await scheduledSeats(db, room)).claims[0].uid, uid);
  discord = "110000000000000002";
  assert.equal((await scheduledSeats(db, room)).claims[0].discord, discord);
  uid = "second";
  assert.equal((await scheduledSeats(db, room)).claims[0].uid, uid);
  room.players[0].team = "LSU";
  assert.equal((await scheduledSeats(db, room)).claims[0].team, "LSU");
  discord = "";
  assert.equal((await scheduledSeats(db, room)).claims[0].discord, undefined);
});

test("concurrent privacy checks coalesce but a changed public bucket fails closed", async () => {
  let calls = 0;
  const db = {
    storage: { getBucket: async () => ({ data: { public: ++calls > 1 } }) },
  } as unknown as SupabaseClient;
  await Promise.all([verifyVault(db), verifyVault(db)]);
  assert.equal(calls, 1);
  await assert.rejects(verifyVault(db));
});

test("idle signup sweep skips duplicate downloads, a new version and direct DM bypass the skip", async () => {
  let version = 1,
    reads = 0;
  const db = scheduledClient({
    storage: {
      getBucket: async () => ({ data: { public: false } }),
      from: () => ({
        list: async () => ({
          data: [{ name: String(version).padStart(12, "0") + ".json" }],
        }),
        download: async () => {
          reads++;
          return { data: { text: async () => JSON.stringify("") } };
        },
      }),
    },
  } as unknown as SupabaseClient);
  await notifyJoin(db);
  await notifyJoin(db);
  assert.equal(reads, 1);
  version++;
  await notifyJoin(db);
  assert.equal(reads, 2);
  await notifyJoin(db, "direct");
  assert.equal(reads, 3);
});

test("film scheduling fetches the week and publication markers, leaving clips and the roster alone", async (t) => {
  const env = { ...process.env };
  t.after(() => {
    for (const key of Object.keys(process.env))
      if (!(key in env)) delete process.env[key];
    Object.assign(process.env, env);
  });
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://fixture.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";
  const posts = { "2029/5/film-preview": "posted" };
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "fixture.invalid");
    assert.equal(
      url.searchParams.get("select"),
      "year:season_data->seasonYear,week:season_data->currentWeek,posts:season_data->weekDeliveries",
    );
    return Response.json({ year: 2029, week: 5, posts });
  });
  assert.deepEqual(await deliveryClock(), {
    seasonYear: 2029,
    currentWeek: 5,
    weekDeliveries: posts,
  });
});
