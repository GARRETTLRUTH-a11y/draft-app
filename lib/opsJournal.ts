import { adminDB, append, latest } from "./genesisStore";
import { weeklyRelease } from "./genesisRelease";
import type { SeasonData } from "./season";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Entry = {
  at: string;
  stage: number;
  title: string;
  failed?: boolean;
};
export async function updateStore<T>(
  db: SupabaseClient,
  path: string,
  change: (current: T | null) => T | null,
) {
  for (let i = 0; i < 3; i++) {
    const { version, value } = await latest<T>(db, path);
    const next = change(value);
    if (!next || JSON.stringify(value) === JSON.stringify(next)) return false;
    if (await append(db, path, version, next)) return true;
  }
  throw Error("Storage busy");
}
export async function audit(room: SeasonData, title: string, failed = false) {
  if (!weeklyRelease()) return;
  try {
    const item: Entry = {
      at: new Date().toISOString(),
      stage: room.currentWeek,
      title,
      failed,
    };
    await updateStore<Entry[]>(
      adminDB(),
      "journal-" + room.seasonYear,
      (log) => [item, ...(log || [])],
    );
  } catch {
    console.warn("Genesis commissioner activity log unavailable");
  }
}
