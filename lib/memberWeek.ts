import { cpuAt } from "./autopilot";
import type { SeasonData } from "./season";
import type { readSnapshot } from "./readDynasty";
import { buildWeeklyPreview } from "./weeklyPreview";

// Only the aligned, public part of a verified slate can augment a member view.
// Keep RTA as the fallback during a week change or a provider outage.
export function weeklyBundle(
  room: SeasonData,
  snapshot: Awaited<ReturnType<typeof readSnapshot>>,
  league: number,
  now = Date.now(),
  includeNext = false,
) {
  const { review, details, lookahead } = buildWeeklyPreview(
    room,
    snapshot,
    league,
    now,
    includeNext,
  );
  const { year, stage, syncedAt } = review.week;
  if (
    details.ahead ||
    !details.verified ||
    now - Date.parse(syncedAt) > 3600000
  )
    return null;
  const inGame = review.rows.filter(
    (row) => row.eaReady === true && !row.autoPilot,
  );
  return {
    ...(includeNext
      ? {
          nextPvp: lookahead?.games.length
            ? lookahead.games
                .filter((g) => g.kind === "PvP" && !g.final)
                .map(({ away, home }) => ({ away, home }))
            : undefined,
        }
      : {}),
    gameReady: inGame.map((row) => row.id),
    readyTeams: inGame.map((row) => row.team),
    ratings: review.rows.filter((row) => row.ratings).length,
    byes: details.coaches.filter((c) => c.game === "Bye").map((c) => c.team),
    year,
    stage,
    syncedAt,
    ready: review.rows.filter(
      (row) =>
        !cpuAt(room, row.team, stage) &&
        (row.roomReady || inGame.includes(row)),
    ).length,
    games: details.games.map(({ away, home, final }) => ({
      away,
      home,
      final,
    })),
  };
}
// The roster shares team names. Player IDs remain inside the server cache.
export type WeeklyBundle = NonNullable<ReturnType<typeof weeklyBundle>>;
export function coachWeek(
  bundle: WeeklyBundle,
  room: SeasonData,
  playerName?: string,
) {
  const { gameReady, ...week } = bundle;
  const players = room.players.filter(
    (p) => p.name.toLowerCase() === playerName?.toLowerCase(),
  );
  return {
    ...week,
    readyInGame: players.length === 1 && gameReady.includes(players[0].id),
  };
}
export function memberWeek(...args: Parameters<typeof weeklyBundle>) {
  const bundle = weeklyBundle(...args);
  return bundle ? coachWeek(bundle, args[0]) : null;
}
export type MemberWeek = ReturnType<typeof coachWeek>;
