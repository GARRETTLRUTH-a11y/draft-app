import type { SeasonData } from "./season";
import { buildTeams } from "./teamDashboard";
import { connectDynasty, snapshotFrom } from "./readDynasty";
import type { BonusFeed } from "./bonusBook";

export async function bonusFeed(
  room: SeasonData,
  source: Awaited<ReturnType<typeof connectDynasty>>,
  league: number,
): Promise<BonusFeed> {
  const season = room.seasonYear;
  const [snap, history, watch] = await Promise.all([
    snapshotFrom(source, true),
    source.api.listLeagueHistory({ season }).catch(() => null),
    source.api.listHeismanWatch({ period: "current" }).catch(() => null),
  ]);
  const board = buildTeams(room, snap, league);
  return {
    board,
    history:
      history?.league_id === league && history.data_version === board.version
        ? history.data.filter((h) => h.season === season)
        : [],
    watch:
      watch?.league_id === league &&
      watch.data_version === board.version &&
      watch.period?.season === season &&
      watch.period.id === snap.league.data.current_period?.id
        ? watch.data
        : [],
  };
}
