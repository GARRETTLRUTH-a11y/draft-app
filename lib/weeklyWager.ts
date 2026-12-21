import type { GenesisPick, GenesisPickMatchup, SeasonData } from "./season";
import { formatWeekLabel } from "./season";
import { currentDynastyWeek, teamKey, type WeekGame } from "./dynasty";
import { kickoffClosed, plays, thisWeek } from "./playerWeek";
import { genesisBankrollRows, GENESIS_STARTING_BANKROLL } from "./pickLedger";

export type WagerInput = {
  matchupId: string;
  side: "away" | "home";
  wager: number;
  awayLine: number;
  revision: string | null;
};
export type Coach = Pick<
  GenesisPick,
  "discordUserId" | "discordUsername" | "team"
> & { playerName?: string };

export function revision(pick?: GenesisPick) {
  return pick?.editedAt ?? pick?.pickedAt ?? null;
}

export function wagerLimit(
  room: SeasonData,
  user: string,
  previous?: GenesisPick,
) {
  const row = genesisBankrollRows(room).find((r) => r.discordUserId === user);
  return row
    ? Math.max(
        0,
        Math.floor(row.bankroll - row.pendingWagers + (previous?.wager ?? 0)),
      )
    : GENESIS_STARTING_BANKROLL;
}

export function wagerClosed(
  room: SeasonData,
  m: GenesisPickMatchup,
  now = Date.now(),
  games: WeekGame[] = [],
) {
  if (
    !thisWeek(room, m) ||
    m.status !== "open" ||
    kickoffClosed(m, now) ||
    m.finalAwayScore != null ||
    m.finalHomeScore != null
  )
    return true;
  const snapshot = currentDynastyWeek(
    room,
    room.periodLabel?.trim() || formatWeekLabel(room.currentWeek),
  );
  return [...games, ...(snapshot?.games ?? [])].some(
    (g) =>
      g.final &&
      [teamKey(g.home), teamKey(g.away)].sort().join("|") ===
        [teamKey(m.homeTeam), teamKey(m.awayTeam)].sort().join("|"),
  );
}

export function applyWager(
  room: SeasonData,
  coach: Coach,
  input: WagerInput,
  now = Date.now(),
  games: WeekGame[] = [],
) {
  const state = room.genesisPicks;
  const match = state?.matchups.find((m) => m.id === input.matchupId);
  if (!state || !match || wagerClosed(room, match, now, games))
    return { error: "Picks are closed for this matchup." } as const;
  if (input.side !== "away" && input.side !== "home")
    return { error: "Choose a side." } as const;
  if (!Number.isSafeInteger(input.wager) || input.wager < 1)
    return { error: "Enter a whole-dollar amount of at least $1." } as const;
  if (!Number.isFinite(input.awayLine) || match.awayLine !== input.awayLine)
    return { error: "The spread changed. Review the current line." } as const;
  const { discordUserId: user, discordUsername, team, playerName } = coach;
  if (playerName) {
    const players = room.players.filter(
      (p) => p.name.trim().toLowerCase() === playerName.trim().toLowerCase(),
    );
    if (players.length !== 1 || !team || players[0].team !== team)
      return { error: "Check your team assignment and try again." } as const;
  }
  if (plays(team, match.awayTeam, match.homeTeam))
    return { error: "You can’t pick your own game." } as const;
  const old = match.picks[user];
  if (old?.lockedPrice)
    return { error: "This fixed-price ticket cannot be edited." } as const;
  if (input.revision !== revision(old))
    return {
      error: "Your pick changed. Review your saved pick before editing.",
    } as const;
  if (old?.side === input.side && old.wager === input.wager)
    return { error: "That pick is already saved." } as const;
  const limit = wagerLimit(room, user, old);
  if (input.wager > limit)
    return { error: `You can wager up to $${limit} on this game.` } as const;
  const stamp = new Date(
    Math.max(now, old ? Date.parse(revision(old)!) + 1 : 0),
  ).toISOString();
  const pick: GenesisPick = {
    discordUserId: user,
    discordUsername,
    team: old?.team ?? team,
    side: input.side,
    wager: input.wager,
    pickedAt: old?.pickedAt ?? stamp,
    ...(old ? { editedAt: stamp } : {}),
  };
  const next = {
    ...match,
    picks: { ...match.picks, [user]: pick },
    pickSyncPending: true,
  };
  const data: SeasonData = {
    ...room,
    genesisPicks: {
      ...state,
      bankrollStartedAt: state.bankrollStartedAt || stamp,
      matchups: state.matchups.map((m) => (m === match ? next : m)),
    },
  };
  return { data, pick, match: next } as const;
}
