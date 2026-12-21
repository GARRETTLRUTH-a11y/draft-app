// Pure play-money rules shared by the Discord bot and league dashboard.
import { cpuMatch } from "./autopilot";
import type {
  GenesisPick,
  GenesisPickMatchup,
  GenesisPicksState,
  SeasonData,
} from "./season";

import {
  GENESIS_STARTING_BANKROLL,
  grade,
  profit,
  type Offer,
} from "./sportsbook";
export { GENESIS_STARTING_BANKROLL };

export function tickets(
  m: GenesisPickMatchup,
): (GenesisPick & { price: Offer })[] {
  return [
    ...Object.values(m.picks ?? {}).map((p) => ({
      ...p,
      price: p.lockedPrice ?? {
        market: "spread" as const,
        side: p.side,
        points: p.side === "away" ? m.awayLine : -m.awayLine,
        odds: 100,
      },
    })),
    ...(m.marketPicks ?? []),
  ];
}

export function ticketResult(
  m: GenesisPickMatchup,
  t: ReturnType<typeof tickets>[number],
) {
  const stake = Number.isFinite(t.wager)
    ? Math.max(0, Math.floor(t.wager!))
    : 0;
  const late =
    t.lockedPrice &&
    m.scheduledKickoffAt &&
    Date.parse(m.scheduledKickoffAt) <= Date.parse(t.pickedAt);
  const result =
    m.status === "voided" || late
      ? "void"
      : m.status !== "settled"
        ? "pending"
        : t.price.market === "spread" && !t.lockedPrice && m.atsWinner
          ? m.atsWinner === "push"
            ? "push"
            : t.side === m.atsWinner
              ? "won"
              : "lost"
          : grade(t.price, {
              away: m.finalAwayScore!,
              home: m.finalHomeScore!,
            });
  const net =
    result === "lost"
      ? -stake
      : result === "won"
        ? profit(stake, t.price.odds)
        : 0;
  return { result, net, stake };
}
export function pickHistory(matches: GenesisPickMatchup[], discord: string) {
  return matches
    .flatMap((m) =>
      tickets(m)
        .filter((p) => p.discordUserId === discord && !!p.wager)
        .map((p) => ({
          year: m.seasonYear,
          week: m.seasonWeek,
          stage: m.stage,
          away: m.awayTeam,
          home: m.homeTeam,
          placed: p.pickedAt,
          price: p.price,
          ...ticketResult(m, p),
          final:
            m.status === "settled"
              ? m.finalAwayScore + "–" + m.finalHomeScore
              : null,
        })),
    )
    .sort((a, b) => b.placed.localeCompare(a.placed));
}

export function saveGenesisPick(
  seasonData: SeasonData,
  matchupId: string,
  pick: GenesisPick,
  price?: Offer,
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

  if (cpuMatch(seasonData, matchup) || matchup.cpuOnly)
    return { ok: false, error: "CPU* matchup. Picks are unavailable." };
  if (matchup.status === "locked") {
    return {
      ok: false,
      error: "Picks are closed because this game has started.",
    };
  }
  if (matchup.status === "settled") {
    return {
      ok: false,
      error: "Picks are closed because this matchup is already final.",
    };
  }
  if (matchup.status === "voided") {
    return {
      ok: false,
      error: "This Genesis line was voided, so picks no longer count.",
    };
  }

  if (
    price &&
    (price.side !== pick.side ||
      !Number.isFinite(price.points) ||
      !Number.isFinite(price.odds) ||
      Math.abs(price.odds) < 100)
  )
    return { ok: false, error: "Invalid selection. Refresh the line." };
  if (price) pick = { ...pick, lockedPrice: price };
  const extra = price && price.market !== "spread" ? price : undefined;
  const previous = extra
    ? matchup.marketPicks?.find(
        (t) =>
          t.discordUserId === pick.discordUserId &&
          t.price.market === extra.market,
      )
    : matchup.picks[pick.discordUserId];
  if (previous) {
    return {
      ok: false,
      error: "Your pick and wager for this matchup are already locked.",
    };
  }

  if (!Number.isInteger(pick.wager) || (pick.wager || 0) <= 0) {
    return { ok: false, error: "Enter a whole-dollar wager of at least $1." };
  }

  const availableBankroll = genesisAvailableBankroll(
    seasonData,
    pick.discordUserId,
  );
  if ((pick.wager || 0) > availableBankroll) {
    return {
      ok: false,
      error: `That wager exceeds your available $${availableBankroll} bankroll.`,
    };
  }

  const matchups = state.matchups.map((item) =>
    item.id === matchupId
      ? extra
        ? {
            ...item,
            marketPicks: [
              ...(item.marketPicks ?? []),
              { ...pick, price: extra },
            ],
          }
        : {
            ...item,
            picks: {
              ...item.picks,
              [pick.discordUserId]: pick,
            },
          }
      : item,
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

type Movement = { at: string; label: string; delta: number };
export function balanceHistory(seasonData: SeasonData, user: string) {
  const items: Movement[] = [];
  genesisBankrollRows(seasonData, { user, items });
  let cents = GENESIS_STARTING_BANKROLL * 100;
  return items
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((item) => {
      cents += Math.round(item.delta * 100);
      return { ...item, balance: cents / 100 };
    })
    .reverse();
}
export function genesisBankrollRows(
  seasonData: SeasonData,
  log?: { user: string; items: Movement[] },
): GenesisBankrollRow[] {
  const state: GenesisPicksState = seasonData.genesisPicks || { matchups: [] };
  const rows = new Map<string, GenesisBankrollRow>();
  const teamAssignments = new Map<
    string,
    { team: string; pickedAt: string }[]
  >();

  for (const matchup of state.matchups) {
    for (const pick of tickets(matchup)) {
      const row = rows.get(pick.discordUserId) || {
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
      const { stake, result, net } = ticketResult(matchup, pick);
      if (result === "pending") row.pendingWagers += stake;
      else if (stake > 0 && result !== "void") {
        if (log?.user === pick.discordUserId && net)
          log.items.push({
            at: matchup.settledAt || pick.pickedAt,
            label:
              matchup.awayTeam +
              " at " +
              matchup.homeTeam +
              " · " +
              pick.price.market,
            delta: net,
          });
        row.settledWagers++;
        row.profitLoss = Math.round((row.profitLoss + net) * 100) / 100;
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
        const activeTeam = [...assignments].reverse().find((assignment) => {
          const assignedMs = new Date(assignment.pickedAt).getTime();
          return Number.isFinite(assignedMs) && assignedMs <= gameMs;
        })?.team;
        if (!activeTeam || normalize(activeTeam) !== normalize(winningTeam)) {
          continue;
        }

        if (log?.user === row.discordUserId)
          log.items.push({
            at: game.sourceTimestamp,
            label:
              winningTeam +
              (game.gameType === "pvp" ? " · PvP bonus" : " · CPU bonus"),
            delta: game.gameType === "pvp" ? 25 : 5,
          });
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
      Math.round(
        (GENESIS_STARTING_BANKROLL + row.profitLoss + row.winBonuses) * 100,
      ) / 100;
    row.availableBankroll = Math.max(
      0,
      Math.round((row.bankroll - row.pendingWagers) * 100) / 100,
    );
  }

  return [...rows.values()].sort(
    (a, b) =>
      b.bankroll - a.bankroll ||
      b.winBonuses - a.winBonuses ||
      b.profitLoss - a.profitLoss ||
      b.settledWagers - a.settledWagers ||
      a.discordUsername.localeCompare(b.discordUsername),
  );
}

export function genesisAvailableBankroll(
  seasonData: SeasonData,
  discordUserId: string,
) {
  const state = seasonData.genesisPicks || { matchups: [] };
  return (
    genesisBankrollRows({ ...seasonData, genesisPicks: state }).find(
      (row) => row.discordUserId === discordUserId,
    )?.availableBankroll ?? GENESIS_STARTING_BANKROLL
  );
}

function normalize(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
