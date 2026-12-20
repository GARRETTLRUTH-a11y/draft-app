// Pure play-money rules shared by the Discord bot and league dashboard.
import type { GenesisPick, GenesisPickMatchup, GenesisPicksState, SeasonData } from "./season";

export const GENESIS_STARTING_BANKROLL = 500;

export function saveGenesisPick(
  seasonData: SeasonData,
  matchupId: string,
  pick: GenesisPick
):
  | { ok: false; error: string }
  | {
      ok: true;
      seasonData: SeasonData;
      previous: GenesisPick | undefined;
      matchup: GenesisPickMatchup;
    } {
  const state: GenesisPicksState = seasonData.genesisPicks || { matchups: [] };
  const matchup = state.matchups.find((item) => item.id === matchupId);

  if (!matchup) {
    return { ok: false, error: "That Genesis matchup could not be found." };
  }

  if (matchup.status === "locked") {
    return { ok: false, error: "Picks are closed because this game has started." };
  }
  if (matchup.status === "settled") {
    return { ok: false, error: "Picks are closed because this matchup is already final." };
  }
  if (matchup.status === "voided") {
    return { ok: false, error: "This Genesis line was voided, so picks no longer count." };
  }

  const previous = matchup.picks[pick.discordUserId];
  if (previous) {
    return { ok: false, error: "Your pick and wager for this matchup are already locked." };
  }

  if (!Number.isInteger(pick.wager) || (pick.wager || 0) <= 0) {
    return { ok: false, error: "Enter a whole-dollar wager of at least $1." };
  }

  const availableBankroll = genesisAvailableBankroll(
    seasonData,
    pick.discordUserId
  );
  if ((pick.wager || 0) > availableBankroll) {
    return {
      ok: false,
      error: `That wager exceeds your available $${availableBankroll} bankroll.`,
    };
  }

  const matchups = state.matchups.map((item) =>
    item.id === matchupId
      ? {
          ...item,
          picks: {
            ...item.picks,
            [pick.discordUserId]: pick,
          },
        }
      : item
  );

  return {
    ok: true,
    seasonData: {
      ...seasonData,
      genesisPicks: {
        ...state,
        bankrollStartedAt: state.bankrollStartedAt || pick.pickedAt,
        matchups,
      },
    },
    previous,
    matchup,
  };
}

export type GenesisBankrollRow = {
  discordUserId: string;
  discordUsername: string;
  bankroll: number;
  profitLoss: number;
  winBonuses: number;
  cpuWins: number;
  pvpWins: number;
  pendingWagers: number;
  availableBankroll: number;
  settledWagers: number;
};

export function genesisBankrollRows(
  seasonData: SeasonData
): GenesisBankrollRow[] {
  const state: GenesisPicksState = seasonData.genesisPicks || { matchups: [] };
  const rows = new Map<string, GenesisBankrollRow>();
  const teamAssignments = new Map<
    string,
    { team: string; pickedAt: string }[]
  >();

  for (const matchup of state.matchups) {
    for (const pick of Object.values(matchup.picks || {})) {
      const row =
        rows.get(pick.discordUserId) ||
        {
          discordUserId: pick.discordUserId,
          discordUsername: pick.discordUsername,
          bankroll: GENESIS_STARTING_BANKROLL,
          profitLoss: 0,
          winBonuses: 0,
          cpuWins: 0,
          pvpWins: 0,
          pendingWagers: 0,
          availableBankroll: GENESIS_STARTING_BANKROLL,
          settledWagers: 0,
        };

      row.discordUsername = pick.discordUsername || row.discordUsername;
      if (pick.team?.trim()) {
        const assignments = teamAssignments.get(pick.discordUserId) || [];
        assignments.push({ team: pick.team.trim(), pickedAt: pick.pickedAt });
        teamAssignments.set(pick.discordUserId, assignments);
      }
      const wager =
        typeof pick.wager === "number" && Number.isFinite(pick.wager)
          ? Math.max(0, Math.floor(pick.wager))
          : 0;

      if (wager > 0 && matchup.status === "settled" && matchup.atsWinner) {
        row.settledWagers++;
        if (matchup.atsWinner !== "push") {
          row.profitLoss += pick.side === matchup.atsWinner ? wager : -wager;
        }
      } else if (
        wager > 0 &&
        (matchup.status === "open" || matchup.status === "locked")
      ) {
        row.pendingWagers += wager;
      }

      rows.set(pick.discordUserId, row);
    }
  }

  for (const assignments of teamAssignments.values()) {
    assignments.sort((a, b) => a.pickedAt.localeCompare(b.pickedAt));
  }

  const bankrollStartedMs = state.bankrollStartedAt
    ? new Date(state.bankrollStartedAt).getTime()
    : Number.NaN;
  const countedGames = new Set<string>();

  if (Number.isFinite(bankrollStartedMs)) {
    for (const game of seasonData.genesisHistory?.games || []) {
      if (countedGames.has(game.id)) continue;
      countedGames.add(game.id);
      if (game.gameType !== "cpu" && game.gameType !== "pvp") continue;
      if (game.scoreA === game.scoreB || !game.sourceTimestamp) continue;

      const gameMs = new Date(game.sourceTimestamp).getTime();
      if (!Number.isFinite(gameMs) || gameMs < bankrollStartedMs) continue;
      const winningTeam = game.scoreA > game.scoreB ? game.teamA : game.teamB;

      for (const row of rows.values()) {
        const assignments = teamAssignments.get(row.discordUserId) || [];
        const activeTeam = [...assignments]
          .reverse()
          .find((assignment) => {
            const assignedMs = new Date(assignment.pickedAt).getTime();
            return Number.isFinite(assignedMs) && assignedMs <= gameMs;
          })?.team;
        if (!activeTeam || normalize(activeTeam) !== normalize(winningTeam)) {
          continue;
        }

        if (game.gameType === "pvp") {
          row.pvpWins++;
          row.winBonuses += 25;
        } else {
          row.cpuWins++;
          row.winBonuses += 5;
        }
      }
    }
  }

  for (const row of rows.values()) {
    row.bankroll =
      GENESIS_STARTING_BANKROLL + row.profitLoss + row.winBonuses;
    row.availableBankroll = Math.max(0, row.bankroll - row.pendingWagers);
  }

  return [...rows.values()].sort(
    (a, b) =>
      b.bankroll - a.bankroll ||
      b.winBonuses - a.winBonuses ||
      b.profitLoss - a.profitLoss ||
      b.settledWagers - a.settledWagers ||
      a.discordUsername.localeCompare(b.discordUsername)
  );
}

export function genesisAvailableBankroll(
  seasonData: SeasonData,
  discordUserId: string
) {
  const state = seasonData.genesisPicks || { matchups: [] };
  return (
    genesisBankrollRows({ ...seasonData, genesisPicks: state }).find(
      (row) => row.discordUserId === discordUserId
    )?.availableBankroll ?? GENESIS_STARTING_BANKROLL
  );
}

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
