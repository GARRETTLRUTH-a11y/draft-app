import type { SupabaseClient } from "@supabase/supabase-js";
import { genesisRoom } from "./genesisRelease";
import type { SeasonData } from "./season";

type Row = { user_id?: string; updated_at: string; season_data: SeasonData };
type Saved = { version: string; json: string; expires: number };

// Only service clients created by authenticated scheduled handlers opt in.
// No shared HTTP cache, no caller tokens, and no stale-on-error responses.
// All room writers advance updated_at (also the optimistic write guard).
const scheduled = new WeakSet<SupabaseClient>();
export function scheduledClient<T extends SupabaseClient>(db: T): T {
  scheduled.add(db);
  return db;
}
export function isScheduled(db: SupabaseClient) {
  return scheduled.has(db);
}

const rooms = new Map<string, Saved>();
const roomKey = (id: string) => process.env.NEXT_PUBLIC_SUPABASE_URL + "/" + id;
function cached(id: string) {
  const key = roomKey(id);
  const entry = rooms.get(key);
  if (entry && entry.expires > Date.now()) return entry;
  rooms.delete(key);
}

function remember(id: string, row: Row) {
  if (!row.updated_at || !row.season_data) return;
  const json = JSON.stringify(row.season_data);
  if (json.length > 2_000_000) return;
  // Bound both retention and space. Each consumer gets its own copy.
  if (rooms.size >= 8 && !rooms.has(roomKey(id)))
    rooms.delete(rooms.keys().next().value!);
  rooms.set(roomKey(id), {
    version: row.updated_at,
    json,
    expires: Date.now() + 15 * 60_000,
  });
}

// Background jobs starting together share the same query, but a later
// request (e.g. a lease verification) always checks the database again.
const running = new WeakMap<SupabaseClient, Promise<Row | null>>();
export async function scheduledRoom(db: SupabaseClient): Promise<Row | null> {
  const pending = running.get(db);
  if (pending) return structuredClone(await pending);
  const load = readCurrent(db);
  running.set(db, load);
  // Only combine reads started in the same turn, never a read made
  // after an awaited write, even if the earlier query is still in flight.
  queueMicrotask(() => running.delete(db));
  return load;
}

async function readCurrent(db: SupabaseClient): Promise<Row | null> {
  const prior = cached(genesisRoom);
  if (prior) {
    const { data, error } = await db
      .from("seasons")
      .select("updated_at,user_id")
      .eq("id", genesisRoom)
      .maybeSingle();
    if (!error && !data) return null;
    if (!error && data?.updated_at === prior.version)
      return {
        user_id: data.user_id,
        updated_at: prior.version,
        season_data: JSON.parse(prior.json),
      };
  }
  const { data, error } = await db
    .from("seasons")
    .select("season_data,updated_at,user_id")
    .eq("id", genesisRoom)
    .maybeSingle();
  if (error || !data) return null;
  remember(genesisRoom, data);
  return data;
}

type ReminderRow = Row & { id: string };
export async function reminderRows(db: SupabaseClient): Promise<ReminderRow[]> {
  // Only rooms with reminders or a picks ledger can produce work. Even an
  // empty matchups array can have a weekly recap due. Re-evaluate every clock
  // deadline on every run, including runs with zero changed rows.
  const index = await db
    .from("seasons")
    .select("id,updated_at")
    .or(
      "season_data->reminders->0.not.is.null,season_data->genesisPicks.not.is.null",
    );
  if (index.error || !index.data) {
    const all = await db.from("seasons").select("id,season_data,updated_at");
    if (all.error) throw all.error;
    return all.data ?? [];
  }
  const rows = new Map<string, ReminderRow>();
  const changed: string[] = [];
  for (const { id, updated_at } of index.data) {
    const prior = cached(id);
    if (prior && prior.version === updated_at)
      rows.set(id, { id, updated_at, season_data: JSON.parse(prior.json) });
    else changed.push(id);
  }
  for (let start = 0; start < changed.length; start += 75) {
    const result = await db
      .from("seasons")
      .select("id,season_data,updated_at")
      .in("id", changed.slice(start, start + 75));
    if (result.error) throw result.error;
    for (const row of result.data ?? []) {
      remember(row.id, row);
      rows.set(row.id, row);
    }
  }
  return index.data.flatMap(({ id }) => rows.get(id) ?? []);
}

// A checkpoint is recorded only after the queue was successfully inspected.
// A cold start, invalidation or due retry always runs the normal worker.
export class IdleQueue {
  private mark?: {
    project: string;
    inputs: string;
    version: number;
    until: number;
  };

  async unchanged(inputs: string, version: () => Promise<number>) {
    const mark = this.mark;
    if (
      !mark ||
      mark.project !== roomKey(genesisRoom) ||
      mark.inputs !== inputs ||
      Date.now() >= mark.until
    )
      return false;
    try {
      return mark.version === (await version()) && Date.now() < mark.until;
    } catch {
      return false;
    }
  }

  idle(inputs: string, version: number, retry = Infinity) {
    this.mark = {
      project: roomKey(genesisRoom),
      inputs,
      version,
      until: Math.min(retry, Date.now() + 15 * 60_000),
    };
  }
}
