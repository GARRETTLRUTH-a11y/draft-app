import { cpuAt } from "./autopilot";
import { currentDynastyWeek, gameLine, type DynastyWeek } from "./dynasty";
import type { DiscordWeekSummary } from "@/lib/discord";

export type SeasonPlayer = {
  id: number;
  name: string;
  team?: string;
  // EA team ratings used by the commissioner-facing matchup/line tools.
  overallRating?: number;
  offenseRating?: number;
  defenseRating?: number;
  // Host-set status flags shown in Manage Players -- purely informational,
  // don't affect ready/advance/extension logic.
  noResponse24h?: boolean;
  onVacation?: boolean;
};

export type GenesisGameType = "pvp" | "cpu" | "unknown";

export type GenesisHistoricalGame = {
  id: string;
  sourceChannelId: string;
  sourceMessageId: string;
  sourceTimestamp?: string;
  seasonYear?: number;
  stage?: string;
  teamA: string;
  scoreA: number;
  teamB: string;
  scoreB: number;
  gameType: GenesisGameType;
  playerA?: string;
  playerB?: string;
};

export type GenesisPostseasonAchievementType =
  | "conference_championship_appearance"
  | "conference_championship"
  | "playoff_appearance"
  | "semifinal_appearance"
  | "championship_appearance"
  | "championship";

export type GenesisPostseasonAchievement = {
  id: string;
  sourceChannelId: string;
  sourceMessageId: string;
  sourceTimestamp?: string;
  seasonYear?: number;
  team?: string;
  player?: string;
  type: GenesisPostseasonAchievementType;
  label?: string;
};

export type GenesisHistory = {
  games: GenesisHistoricalGame[];
  postseasonAchievements?: GenesisPostseasonAchievement[];
  // Per Discord text/thread channel high-water marks. Automatic line
  // generation uses these to fetch only messages newer than the last sync.
  sourceCursors?: Record<string, string>;
  lastSyncedAt: string;
  messagesScanned: number;
  sourceCounts: Record<string, number>;
  lastSyncMode?: "full" | "incremental";
};

export type GenesisPickSide = "away" | "home";
export type GenesisVoidReason = "auto_sim" | "force_win" | "forfeit" | "void";

export type GenesisPick = {
  editedAt?: string;
  lockedPrice?: import("./sportsbook").Offer;
  discordUserId: string;
  discordUsername: string;
  side: GenesisPickSide;
  // Team owned by this Discord player when the wager was placed. Used to
  // award fake-money recovery bonuses for later CPU and PvP wins.
  team?: string;
  // Fake-money amount risked against the locked spread. Older picks created
  // before bankroll play was introduced have no wager and remain accuracy-only.
  wager?: number;
  pickedAt: string;
};

export type GenesisPickMatchup = {
  threadPlan?: "normal" | "sim" | "force";
  ruling?: import("./rulings").Ruling;
  previousRulings?: import("./rulings").Ruling[];
  cpuOnly?: boolean;
  forecast?: import("./gameDay").Forecast;
  watch?: import("./pvpWatch").Watch;
  id: string;
  threadId: string;
  threadName: string;
  createdAt: string;
  seasonYear: number;
  // Season progression index when the matchup was created. Older matchups
  // may not have this, so callers should retain a stage/thread-name fallback.
  seasonWeek?: number;
  stage?: string;
  awayTeam: string;
  homeTeam: string;
  neutral: boolean;
  displayLine: string;
  favorite: string | null;
  spread: number;
  // Signed from the away team's perspective: -4.5 means away -4.5,
  // +4.5 means away +4.5, 0 means pick'em.
  awayLine: number;
  // Preserve the model's opening suggestion before the commissioner confirms
  // or changes the public wagering line.
  modelDisplayLine?: string;
  modelAwayLine?: number;
  lineConfirmedAt?: string;
  isGameOfWeek?: boolean;
  status: "open" | "locked" | "settled" | "voided";
  picks: Record<string, GenesisPick>;
  // Additional preview markets stay out of the original Discord spread vote.
  marketPicks?: (GenesisPick & { price: import("./sportsbook").Offer })[];
  gradedBy?: "dynasty";
  starterMessageId?: string;
  pickSummaryMessageId?: string;
  pickSyncPending?: boolean;
  kickoffProposal?: import("./kickoff").Proposal;
  scheduledKickoffAt?: string;
  scheduledKickoffTimeZone?: string;
  // Discord roles corresponding to the two matchup teams. These are used
  // to authorize game-thread controls without requiring a linked website account.
  teamRoleIds?: string[];
  autoLockAtKickoff?: boolean;
  kickoffScheduleMessageId?: string;
  kickoffReminderSentAt?: string;
  discordKickoff?: { lease?: number; notified?: string; eventId?: string };
  finalAwayScore?: number;
  finalHomeScore?: number;
  atsWinner?: GenesisPickSide | "push";
  lockedAt?: string;
  resultPromptSentAt?: string;
  voidReason?: GenesisVoidReason;
  voidedAt?: string;
  settledAt?: string;
  sourceGameId?: string;
};

export type GenesisPicksState = {
  matchups: GenesisPickMatchup[];
  // Prevents old league history from awarding retroactive bankroll bonuses.
  // The recovery program begins when the first wager-enabled matchup is made.
  bankrollStartedAt?: string;
  leaderboardChannelId?: string;
  leaderboardMessageId?: string;
  bankrollLeaderboardMessageId?: string;
  // Eastern date of the last automatic Monday recap. This keeps the
  // five-minute cron runner from posting the same recap more than once.
  weeklyRecapLastSentDate?: string;
  seasonTrophiesMessageId?: string;
  seasonTrophiesSeasonYear?: number;
  seasonTrophiesPostedAt?: string;
};

export type ExtensionStatus = "pending" | "granted" | "denied";

export type ExtensionRequest = {
  id: string;
  playerId: number;
  week: number;
  // The date (YYYY-MM-DD) the player is asking for extra time until. The
  // host picks the actual grant time (date + hour) when approving.
  requestedUntilDate: string;
  expectedPlayAt?: string; // UTC instant, absent on legacy date-only requests
  reason?: string;
  status: ExtensionStatus;
  requestedAt: string;
  resolvedAt?: string;
  grantedUntil?: string;
};

export type AdvanceWindow = {
  startsAt?: string; // Optional opening of a timed window. exactAt is the deadline.
  exactAt?: string; // Absolute deadline when set from Commissioner RTA
  date: string; // YYYY-MM-DD
  startHour: number; // 0-23
  endHour: number; // 0-23
  // Free-text override, e.g. "After the Colorado game completes" -- when
  // set, this is shown everywhere instead of the date/hour range, and
  // there's no concrete Date to count down to, so advanceWindowStart/End
  // just return null.
  customText?: string | null;
};

// A recurring automatic Discord reminder, sent by a background cron job
// (not the app itself, since the app doesn't run when nobody has it open).
// Times are interpreted in REMINDER_TIMEZONE.
export type ReminderSchedule = {
  id: string;
  time: string; // "HH:MM", 24h
  // Ignored when oneTime is true.
  daysOfWeek: number[]; // 0 (Sun) - 6 (Sat)
  // Only used when oneTime is true: the single YYYY-MM-DD (in
  // REMINDER_TIMEZONE) this reminder fires on.
  date?: string | null;
  // A one-time reminder fires once on `date` and is then removed
  // automatically, instead of recurring weekly on daysOfWeek.
  oneTime?: boolean;
  pingEveryone: boolean;
  // "full" (default when unset) posts the whole ready/pending/granted/
  // denied breakdown, same as the manual "Post to Discord" button.
  // "limited" posts just the header + buttons, same as "Post Quick
  // Reminder Link" -- for a lighter-weight nudge that doesn't call
  // anyone out by name.
  messageStyle?: "full" | "limited";
  enabled: boolean;
  // YYYY-MM-DD (in REMINDER_TIMEZONE) this reminder last fired on — guards
  // against sending twice for the same day when the cron job's check
  // interval is shorter than a day.
  lastSentDate?: string | null;
};

export type CoachEvent = {
  syncRole?: boolean;
  action: "add" | "move" | "delete";
  player: number;
  name: string;
  from: string | null;
  to: string | null;
  year: number;
  stage: number;
  label: string;
  at: string;
  afterFinal: boolean;
};
export type SeasonData = {
  pvpArchive?: import("./pvpArchive").Batch;
  coachEvents?: CoachEvent[];
  contactEdits?: Record<number,string>;
  cpuTerms?: { team: string; season: number; from: number; until?: number }[];
  dynastyWeek?: DynastyWeek;
  seasonTitle: string;
  // Optional parent League Hub. Linked seasons open directly from that
  // league's Commissioner Management card instead of stopping at /season.
  leagueHubId?: string | null;
  players: SeasonPlayer[];
  currentWeek: number;
  readyPlayerIdsByWeek: Record<number, number[]>;
  readySourcesByWeek?: Record<number, Record<number, ReadySource>>;
  extensionRequests: ExtensionRequest[];
  // Host-editable override of the auto week label (e.g. a custom name
  // instead of "Week 3"). Resets to null each time the week advances, so it
  // always starts back at the computed default.
  periodLabel?: string | null;
  seasonYear: number;
  // The window the host anticipates advancing during, e.g. Friday 7-10pm.
  // Legacy ranges or a precise deadline.
  advanceWindow?: AdvanceWindow | null;
  sourceDraftId?: string | null;
  reminders?: ReminderSchedule[];
  // League-specific realignment. Keys are canonical team names and values
  // are conferences from the shared CFB conference list. This leaves the
  // base team catalog unchanged for every other league/season.
  teamConferenceOverrides?: Record<string, string>;
  // Parsed Discord results used by the Genesis Lines model.
  genesisHistory?: GenesisHistory;
  lastWeekReview?: {
    year:number; stage:number; label:string; syncedAt:string; version:number;
    complete:boolean; partial:boolean; ready:number;total:number;finals:number;graded:number;pending:number;
    coverage:{title:string;value:string|null}[];
    games:{away:string;home:string;final:string|null;market:string;kind:string}[];
    people:{team:string;rta:string;hold:string;ovr:number|null;game:string}[];
  };
  // Social ATS picks and the persistent Discord leaderboard.
  wagerVersion?: string;
  bonusTickets?: import("./bonusBook").BonusTicket[];
  genesisPicks?: GenesisPicksState;
  // Commissioner-defined mapping from the dynasty team name used by the
  // season to the authoritative Discord role ID for that team.
  discordTeamRoleIds?: Record<string, string>;
};

// The timezone reminder times are entered/interpreted in.
export const REMINDER_TIMEZONE = "America/New_York";

export const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatReminderTime(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  const period = hour < 12 ? "AM" : "PM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${String(minute || 0).padStart(2, "0")} ${period}`;
}

export function formatReminderDays(daysOfWeek: number[]): string {
  if (daysOfWeek.length === 7) return "Every day";
  return [...daysOfWeek]
    .sort((a, b) => a - b)
    .map((day) => DAY_LABELS[day])
    .join(", ");
}

// Preseason is week 0: the roster-selection phase before weekly check-ins
// begin. Week 1 and onward are the actual regular-season weeks.
export const PRESEASON_WEEK = 0;

// The full season -> playoffs -> offseason progression "Advance" steps
// through, in order. `currentWeek` is just an index into this list -- kept
// as a plain number (not the stage name) so readyPlayerIdsByWeek and
// extensionRequests, which are keyed by week, don't need to change.
export const SEASON_STAGE_LABELS: string[] = [
  "Preseason",
  "Week 0",
  "Week 1",
  "Week 2",
  "Week 3",
  "Week 4",
  "Week 5",
  "Week 6",
  "Week 7",
  "Week 8",
  "Week 9",
  "Week 10",
  "Week 11",
  "Week 12",
  "Week 13",
  "Week 14",
  "Week 15",
  "Conference Championships",
  "CFP First Round",
  "CFP Quarterfinals",
  "CFP Semifinals",
  "CFP National Championship",
  "End of Season",
  "Players Leaving",
  "Transfer Portal / Recruiting — Week 1",
  "Transfer Portal / Recruiting — Week 2",
  "Transfer Portal / Recruiting — Week 3",
  "Transfer Portal / Recruiting — Week 4",
  "National Signing Day",
  "Position Changes",
  "Training Results",
  "Encourage Transfers",
  "Set Up Recruiting Board / Preseason",
  "Next Season Preseason",
];

export function formatWeekLabel(week: number): string {
  // Falls back to a generic label past the end of the list (or for any
  // legacy data with a week number this scheme doesn't cover) instead of
  // breaking -- the host can always retitle via the Current Week override.
  return SEASON_STAGE_LABELS[week] ?? `Week ${week}`;
}

// The big display heading: the (possibly custom) period label plus the
// season year, e.g. "Preseason 2026" or "Week 3 2026".
export function periodHeading(
  periodLabel: string | null | undefined,
  week: number,
  year: number
): string {
  const label = periodLabel?.trim() || formatWeekLabel(week);
  return `${label} ${year}`;
}

export function formatHourLabel(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  const period = normalized < 12 ? "AM" : "PM";
  const displayHour = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${displayHour}:00 ${period}`;
}

export function advanceWindowStart(window: AdvanceWindow | null | undefined): Date | null {
  if (!window || window.customText?.trim()) return null;
  if (window.startsAt && Number.isFinite(Date.parse(window.startsAt))) return new Date(window.startsAt);
  if (window.exactAt && Number.isFinite(Date.parse(window.exactAt))) return new Date(window.exactAt);
  const [year, month, day] = window.date.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day, window.startHour, 0, 0, 0);
}

export function advanceWindowEnd(window: AdvanceWindow | null | undefined): Date | null {
  if (!window || window.customText?.trim()) return null;
  if (window.exactAt && Number.isFinite(Date.parse(window.exactAt))) return new Date(window.exactAt);
  const [year, month, day] = window.date.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day, window.endHour, 0, 0, 0);
}

export function formatAdvanceWindow(window: AdvanceWindow | null | undefined): string {
  const customText = window?.customText?.trim();
  if (customText) return customText;

  const start = advanceWindowStart(window);
  if (!window || !start) return "Not set";
  if (window.startsAt && window.exactAt) {
    const end = advanceWindowEnd(window);
    if (end && end > start) return new Intl.DateTimeFormat("en-US", {
      timeZone: REMINDER_TIMEZONE, weekday:"long", month:"short", day:"numeric",
      hour:"numeric", minute:"2-digit", timeZoneName:"short"
    }).formatRange(start,end);
  }
  if (window.exactAt) return start.toLocaleString("en-US", {
    timeZone: REMINDER_TIMEZONE, weekday:"short", month:"short", day:"numeric",
    hour:"numeric",minute:"2-digit",timeZoneName:"short"
  });
  const dayName = start.toLocaleDateString(undefined, { weekday: "long" });
  return `${dayName}, ${start.toLocaleDateString()}, ${formatHourLabel(window.startHour)} – ${formatHourLabel(window.endHour)}`;
}

// Formats a YYYY-MM-DD date (no time component) as a local calendar date,
// so it doesn't shift a day when displayed in a different timezone.
export function formatReminderDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  if (!year || !month || !day) return dateStr;
  return new Date(year, month - 1, day).toLocaleDateString();
}

// Minimal shape of a completed draft's saved data, enough to pull each
// drafter and the team they ended up with.
type DraftLikeData = {
  drafters: { id: number; name: string }[];
  picks: { drafter: string; item: { name: string } }[];
};

export function createSeasonDataFromDraft(
  seasonTitle: string,
  draftId: string,
  draftData: DraftLikeData
): SeasonData {
  const players: SeasonPlayer[] = draftData.drafters.map((drafter) => {
    const pick = draftData.picks.find((p) => p.drafter === drafter.name);
    return { id: drafter.id, name: drafter.name, team: pick?.item.name };
  });

  return {
    seasonTitle,
    players,
    currentWeek: PRESEASON_WEEK,
    readyPlayerIdsByWeek: { [PRESEASON_WEEK]: [] },
    extensionRequests: [],
    periodLabel: null,
    seasonYear: new Date().getFullYear(),
    advanceWindow: null,
    sourceDraftId: draftId,
    reminders: [],
    teamConferenceOverrides: {},
  };
}

// Parses a simple CSV (RFC 4180-ish: quoted fields, "" for an escaped quote)
// into rows of raw string cells.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

// Builds a season roster from a draft results CSV (the same format this
// app's own "Export Results CSV" produces: Pick,Drafter,Item,...). Each
// drafter's first pick becomes their team; later picks by the same drafter
// are ignored.
export function createSeasonDataFromCsv(
  seasonTitle: string,
  csvText: string
): SeasonData {
  const rows = parseCsv(csvText);
  if (rows.length < 2) {
    throw new Error("That CSV doesn't have any data rows.");
  }

  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const drafterIndex = header.indexOf("drafter");
  const itemIndex = header.indexOf("item");

  if (drafterIndex === -1 || itemIndex === -1) {
    throw new Error('CSV must have "Drafter" and "Item" columns.');
  }

  const players: SeasonPlayer[] = [];
  const seenNames = new Set<string>();

  rows.slice(1).forEach((cells, index) => {
    const name = (cells[drafterIndex] ?? "").trim();
    const team = (cells[itemIndex] ?? "").trim();
    if (!name || seenNames.has(name.toLowerCase())) return;

    seenNames.add(name.toLowerCase());
    players.push({ id: index + 1, name, team: team || undefined });
  });

  if (players.length === 0) {
    throw new Error("No drafters found in that CSV.");
  }

  return {
    seasonTitle,
    players,
    currentWeek: PRESEASON_WEEK,
    readyPlayerIdsByWeek: { [PRESEASON_WEEK]: [] },
    extensionRequests: [],
    periodLabel: null,
    seasonYear: new Date().getFullYear(),
    advanceWindow: null,
    sourceDraftId: null,
    reminders: [],
    teamConferenceOverrides: {},
  };
}

export function readyPlayerIdsForWeek(
  seasonData: SeasonData,
  week: number
): number[] {
  return seasonData.readyPlayerIdsByWeek[week] ?? [];
}

// A player is "accounted for" if they've actually clicked ready, or the
// host has flagged them as on vacation / unresponsive -- either way,
// nothing is waiting on them, so advancing doesn't need to hold for them.
export function isPlayerAccountedFor(
  player: SeasonPlayer,
  readyIds: Set<number>
): boolean {
  return readyIds.has(player.id) || Boolean(player.onVacation) || Boolean(player.noResponse24h);
}

// Pure "mark this player ready for this week" transform, shared by the
// room page's markReady() and the Discord button-click handler so both
// produce identical results from identical fresh data.
export type ReadySource = "Website" | "Discord" | "Commissioner" | "In game";
export function setReadySource(
  room: SeasonData,
  id: number,
  week: number,
  source: ReadySource | null,
): SeasonData {
  const ids = new Set(readyPlayerIdsForWeek(room, week));
  const sources = { ...room.readySourcesByWeek?.[week] };
  if (source) {
    ids.add(id);
    sources[id] = source;
  } else {
    ids.delete(id);
    delete sources[id];
  }
  return {
    ...room,
    readyPlayerIdsByWeek: { ...room.readyPlayerIdsByWeek, [week]: [...ids] },
    readySourcesByWeek: { ...room.readySourcesByWeek, [week]: sources },
  };
}
export function withPlayerMarkedReady(
  room: SeasonData,
  playerId: number,
  week: number,
): SeasonData {
  return setReadySource(room, playerId, week, "Discord");
}

export function pendingExtensionRequests(
  seasonData: SeasonData
): ExtensionRequest[] {
  return seasonData.extensionRequests.filter(
    (request) => request.status === "pending"
  );
}

// Buckets every player into ready/pending/granted/denied/not-ready for a
// given week — shared by the room page's "Post to Discord" button and the
// background reminder cron job, so both produce identical summaries.
export function buildWeekSummary(
  seasonData: SeasonData,
  week: number
): DiscordWeekSummary {
  const readyIds = new Set(readyPlayerIdsForWeek(seasonData, week));

  const snapshot = week === seasonData.currentWeek ? currentDynastyWeek(
    seasonData, seasonData.periodLabel?.trim() || formatWeekLabel(week)
  ) : null;
  const summary: DiscordWeekSummary = {
    ...(snapshot ? { dynasty: { syncedAt: snapshot.syncedAt, lines: snapshot.games.map(gameLine) } } : {}),
    ready: [],
    vacation: [],
    noResponse: [],
    pending: [],
    granted: [],
    denied: [],
    notReady: [],
  };

  seasonData.players.forEach((player) => {
    if (cpuAt(seasonData, player.team, week)) return;
    const person = { name: player.name, team: player.team };

    if (readyIds.has(player.id)) {
      summary.ready.push(person);
      return;
    }

    // Counts as ready for advancing, but shown as its own section rather
    // than lumped into "Ready" so the league can see who's actually out.
    if (player.onVacation) {
      summary.vacation.push(person);
      return;
    }

    if (player.noResponse24h) {
      summary.noResponse.push(person);
      return;
    }

    const extension = seasonData.extensionRequests.findLast(
      (request) => request.playerId === player.id && request.week === week
    );

    if (extension?.status === "pending") {
      summary.pending.push({ ...person, requestedUntilDate: extension.requestedUntilDate });
      return;
    }

    if (extension?.status === "granted") {
      summary.granted.push({ ...person, until: extension.grantedUntil });
      return;
    }

    if (extension?.status === "denied") {
      summary.denied.push(person);
      return;
    }

    summary.notReady.push(person);
  });

  return summary;
}
