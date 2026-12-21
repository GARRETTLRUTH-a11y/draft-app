import type { SupabaseClient } from "@supabase/supabase-js";
import type { SeasonData } from "./season";
import { genesisRoom } from "./genesisRelease";

// Picks, check-ins, and game controls share one JSON column. A stale snapshot
// from another workflow must not erase a newly confirmed wager or thread ID.
export async function saveSeason(
  db: SupabaseClient,
  id: string,
  room: SeasonData,
  title?: string,
  expectedVersion?: string,
) {
  let query = db
    .from("seasons")
    .update({
      ...(title !== undefined ? { title } : {}),
      season_data: room,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (expectedVersion) query = query.eq("updated_at", expectedVersion);
  if (id === genesisRoom) {
    const key = "season_data->>wagerVersion";
    query = room.wagerVersion
      ? query.eq(key, room.wagerVersion)
      : query.is(key, null);
  }
  const { data, error } = await query.select("id, updated_at");
  return {
    data,
    error:
      error ||
      (!data?.length
        ? {
            message: "Season changed or access expired. Refresh and try again.",
          }
        : null),
  };
}
