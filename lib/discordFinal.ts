import type { SupabaseClient } from "@supabase/supabase-js";
import type { SeasonData, GenesisPicksState } from "./season";
import { saveSeason } from "./saveSeason";
import {
  syncGenesisLeaderboard,
  syncGenesisPickSummary,
  syncGenesisStarterButtons,
  maybePostGenesisSeasonTrophies,
  postGenesisFinalToThread,
} from "./genesisPicks";

const metadata = [
  "leaderboardChannelId",
  "leaderboardMessageId",
  "bankrollLeaderboardMessageId",
  "seasonTrophiesMessageId",
  "seasonTrophiesSeasonYear",
  "seasonTrophiesPostedAt",
] as const;

// Discord may create new messages. Merge just those references, never the
// pre-notification room snapshot over intervening check-ins or score edits.
async function rememberMessages(
  db: SupabaseClient,
  seasonId: string,
  before: GenesisPicksState,
  after: GenesisPicksState,
) {
  const changed = metadata.filter(
    (key) => before[key] !== after[key] && after[key] != null,
  );
  if (!changed.length) return true;
  for (let i = 0; i < 3; i++) {
    const { data } = await db
      .from("seasons")
      .select("season_data, updated_at")
      .eq("id", seasonId)
      .maybeSingle();
    const fresh = data?.season_data as SeasonData | undefined;
    const state = fresh?.genesisPicks;
    if (!fresh || !state || !data?.updated_at) return false;
    if (changed.every((key) => state[key] === after[key])) return true;
    if (
      changed.some(
        (key) => state[key] !== before[key] && state[key] !== after[key],
      )
    )
      return false;
    const updates = Object.fromEntries(changed.map((key) => [key, after[key]]));
    const result = await saveSeason(
      db,
      seasonId,
      { ...fresh, genesisPicks: { ...state, ...updates } },
      undefined,
      data.updated_at,
    );
    if (!result.error) return true;
  }
  return false;
}

export async function syncSavedFinal(
  db: SupabaseClient,
  seasonId: string,
  input: Parameters<typeof postGenesisFinalToThread>[0],
) {
  const { matchup, seasonData } = input;
  async function standings() {
    const board = await syncGenesisLeaderboard(seasonData);
    const trophies = await maybePostGenesisSeasonTrophies({
      seasonData: board.seasonData,
      matchup,
    }).catch(() => null);
    const stored = await rememberMessages(
      db,
      seasonId,
      seasonData.genesisPicks!,
      (trophies?.seasonData ?? board.seasonData).genesisPicks!,
    );
    return stored && !board.warning && !!trophies && !trophies.warning;
  }
  const results = await Promise.allSettled([
    syncGenesisPickSummary(matchup, { createIfMissing: false }).then(
      (s) => !s.warning,
    ),
    syncGenesisStarterButtons(seasonId, matchup).then((s) => s.ok || s.skipped),
    standings(),
    postGenesisFinalToThread(input),
  ]);
  return results.every((s) => s.status === "fulfilled" && s.value);
}
