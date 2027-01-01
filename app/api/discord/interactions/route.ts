import { gate, config as botConfig } from "@/lib/botStore";
import { botReply } from "@/lib/botCommands";
import { server as botServer, botId as genesisBotId, validId as botUserId } from "@/lib/discordActivity";
import { historyChannel, historyKind, historyForm, type SubmissionData } from "@/lib/historySubmission";
import { submitHistory } from "@/lib/historyInbox";
import { discordRuling } from "@/lib/commishPvp";
import {active,editFilm} from "@/lib/filmStorage";
import {FilmError,vote as castFilmVote} from "@/lib/filmBallot";
import { syncSavedFinal } from "@/lib/discordFinal";
import { sendPlayRequest } from "@/lib/playRequest";
import { receiptKind, receiptTarget, finishReceipt } from "@/lib/discordReceipt";
import { reportDisconnect } from "@/lib/ruleGame";
import { postReady } from "@/lib/readyNotice";
import { cpuAt } from "@/lib/autopilot";
import { handleKickoff } from "@/lib/kickoffBot";
import { localKickoff, parseKickoffChat, type KickoffTime } from "@/lib/kickoffTime";
import { pinMedia, streamHeader } from "@/lib/pvpMedia";
import { snowflake } from "@/lib/pvpStream";
import { leagueOrigin } from "@/lib/leagueShare";
import { leagueServer } from "@/lib/leagueGuild";
import { saveSeason } from "@/lib/saveSeason";
import { after, NextResponse } from "next/server";
import { genesisRoom, memberRelease } from "@/lib/genesisRelease";
import { wagerClosed, wagerLimit } from "@/lib/weeklyWager";
import { promptButtons } from "@/lib/pvpDispatch";
import { respondToPrompt } from "@/lib/pvpWatch";
import { readWagerRoom, replace as replaceGameRoom, commitWager, retryWager, syncWager } from "@/lib/wagerStore";
import crypto from "node:crypto";
import { currentDynastyWeek, gameLine } from "@/lib/dynasty";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  periodHeading,
  formatWeekLabel,
  withPlayerMarkedReady,
  type ExtensionRequest,
  type SeasonData,
  type SeasonPlayer,
} from "@/lib/season";
import { buildDiscordMessage } from "@/lib/discordMessages";
import { sendDiscordMessage } from "@/lib/discordSend";
import {
  createGenesisPvpThread,
  PVP_PARENT_CHANNEL_ID,
  resolveGenesisTeamRoleIds,
} from "@/lib/discordPvpThreads";
import {
  genesisAvailableBankroll,
  saveGenesisPick,
  settleGenesisMatchupByScore,
  syncGenesisKickoffScheduleMessage,
  syncGenesisLeaderboard,
  syncGenesisPickSummary,
  syncGenesisStarterButtons,
} from "@/lib/genesisPicks";

// Standard 12-byte ASN.1 SPKI prefix for raw Ed25519 public keys -- wraps
// Discord's raw 32-byte hex public key into a format Node's crypto module
// can import, without pulling in an extra dependency just for this.
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

const PERMISSION_ADMINISTRATOR = BigInt("8");
const PERMISSION_MANAGE_THREADS = BigInt("17179869184");

function hasThreadManagementPermission(permissions: string | undefined) {
  if (!permissions) return false;
  try {
    const value = BigInt(permissions);
    return Boolean(value & PERMISSION_ADMINISTRATOR) || Boolean(value & PERMISSION_MANAGE_THREADS);
  } catch {
    return false;
  }
}
function verifyDiscordSignature(
  publicKeyHex: string,
  signatureHex: string,
  timestamp: string,
  rawBody: string
): boolean {
  try {
    const publicKeyDer = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex, "hex")]);
    const publicKey = crypto.createPublicKey({ key: publicKeyDer, format: "der", type: "spki" });
    const signature = Buffer.from(signatureHex, "hex");
    const message = Buffer.from(timestamp + rawBody, "utf8");
    return crypto.verify(null, message, publicKey, signature);
  } catch {
    return false;
  }
}

function ephemeral(content: string) {
  return NextResponse.json({ type: 4, data: { content, flags: 64 } });
}

function genesisFinalScoreModal(
  seasonId: string,
  matchup: NonNullable<SeasonData["genesisPicks"]>["matchups"][number]
) {
  return NextResponse.json({
    type: 9,
    data: {
      custom_id: `genesis_final_score_modal:${seasonId}:${matchup.id}`,
      title: matchup.status === "settled" ? "Edit Final Score" : "Submit Final Score",
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: "away_score",
              label: `${matchup.awayTeam} score`.slice(0, 45),
              style: 1,
              required: true,
              min_length: 1,
              max_length: 3,
              ...(matchup.finalAwayScore != null
                ? { value: String(matchup.finalAwayScore) }
                : { placeholder: "31" }),
            },
          ],
        },
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: "home_score",
              label: `${matchup.homeTeam} score`.slice(0, 45),
              style: 1,
              required: true,
              min_length: 1,
              max_length: 3,
              ...(matchup.finalHomeScore != null
                ? { value: String(matchup.finalHomeScore) }
                : { placeholder: "24" }),
            },
          ],
        },
      ],
    },
  });
}

function genesisPickWagerModal(input: {
  seasonId: string;
  matchupId: string;
  side: "away" | "home";
  team: string;
  lineText: string;
  availableBankroll: number;
  quote?: { line: number };
}) {
  return NextResponse.json({
    type: 9,
    data: {
      custom_id: `genesis_pick_wager:${input.seasonId}:${input.matchupId}:${input.side}`,
      title: "Submit to lock your pick and wager",
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: input.quote
                ? `wager_amount|${input.quote.line}|`
                : "wager_amount",
              label: `Wager on ${input.team} ${input.lineText}`.slice(0, 45),
              style: 1,
              required: true,
              min_length: 1,
              max_length: 6,
              placeholder: `Available bankroll: $${input.availableBankroll}`,
            },
          ],
        },
      ],
    },
  });
}

const LINK_BUTTON_ROW = {
  type: 1,
  components: [
    { type: 2, style: 1, label: "🔗 Link Discord Account", custom_id: "link_account" },
  ],
};

// Same as ephemeral(), but with the Link button attached so someone who
// isn't linked yet can fix that in one click instead of having to type
// /link separately.
function ephemeralNeedsLink(content: string) {
  return NextResponse.json({
    type: 4,
    data: { content, flags: 64, components: [LINK_BUTTON_ROW] },
  });
}

function randomToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

async function createLinkToken(
  admin: SupabaseClient,
  discordUserId: string | undefined,
  discordUsername: string | undefined
) {
  if (!discordUserId) return ephemeral("Couldn't identify your Discord account. Try again.");

  const token = randomToken();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  const { error } = await admin.from("discord_link_tokens").insert({
    token,
    discord_user_id: discordUserId,
    discord_username: discordUsername,
    expires_at: expiresAt,
  });

  if (error) {
    return ephemeral("Something went wrong generating your link. Try again in a moment.");
  }

  const siteUrl = leagueOrigin;
  return ephemeral(
    `Click this link while signed into the site to connect your Discord account (expires in 10 minutes):\n${siteUrl}/link-discord?token=${token}`
  );
}

// Accepts YYYY-MM-DD or M/D/YYYY (with or without leading zeros) and
// normalizes to YYYY-MM-DD, matching what the site's date input produces.
function parseModalDate(raw: string): string | null {
  const trimmed = raw.trim();

  let match = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    const [, year, month, day] = match;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (match) {
    const [, month, day, year] = match;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  return null;
}

function relativeDateInTimeZone(daysFromToday: number, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(new Date())
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  const date = new Date(
    Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + daysFromToday)
  );
  return date.toISOString().slice(0, 10);
}

function parseKickoffDate(raw: string, timeZone: string): string | null {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "today") return relativeDateInTimeZone(0, timeZone);
  if (normalized === "tomorrow") return relativeDateInTimeZone(1, timeZone);
  return parseModalDate(raw);
}

function kickoffDateAutocomplete(timeZone: string, query: string) {
  const choices = [
    {
      name: `Today — ${relativeDateInTimeZone(0, timeZone)}`,
      value: relativeDateInTimeZone(0, timeZone),
    },
    {
      name: `Tomorrow — ${relativeDateInTimeZone(1, timeZone)}`,
      value: relativeDateInTimeZone(1, timeZone),
    },
  ];
  const normalized = query.trim().toLowerCase();
  if (!normalized) return choices;
  return choices.filter(
    (choice) =>
      choice.name.toLowerCase().includes(normalized) ||
      choice.value.startsWith(normalized)
  );
}

const GENESIS_KICKOFF_TIME_ZONES = new Set([
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "America/Anchorage",
  "Pacific/Honolulu",
]);

function parseKickoffTime(raw: string): string | null {
  const match = raw
    .trim()
    .toUpperCase()
    .match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3];

  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;

  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === "AM") {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function zonedKickoffToIso(localValue: string, timeZone: string) {
  const match = localValue.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/
  );
  if (!match) return null;

  const [, y, mo, d, h, mi] = match;
  const targetParts = {
    year: Number(y),
    month: Number(mo),
    day: Number(d),
    hour: Number(h),
    minute: Number(mi),
  };

  const targetUtc = Date.UTC(
    targetParts.year,
    targetParts.month - 1,
    targetParts.day,
    targetParts.hour,
    targetParts.minute,
    0,
    0
  );

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const partsAt = (timestamp: number) => {
    const values: Record<string, number> = {};
    for (const part of formatter.formatToParts(new Date(timestamp))) {
      if (["year", "month", "day", "hour", "minute"].includes(part.type)) {
        values[part.type] = Number(part.value);
      }
    }

    return {
      year: values.year,
      month: values.month,
      day: values.day,
      hour: values.hour,
      minute: values.minute,
    };
  };

  let guess = targetUtc;
  for (let index = 0; index < 4; index++) {
    const shown = partsAt(guess);
    const shownAsUtc = Date.UTC(
      shown.year,
      shown.month - 1,
      shown.day,
      shown.hour,
      shown.minute,
      0,
      0
    );
    const delta = targetUtc - shownAsUtc;
    guess += delta;
    if (delta === 0) break;
  }

  const finalParts = partsAt(guess);
  if (
    finalParts.year !== targetParts.year ||
    finalParts.month !== targetParts.month ||
    finalParts.day !== targetParts.day ||
    finalParts.hour !== targetParts.hour ||
    finalParts.minute !== targetParts.minute
  ) {
    return null;
  }

  return new Date(guess).toISOString();
}

function formatKickoffInZone(iso: string, timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

type DiscordInteraction = {
  id?: string;
  token?: string;
  application_id?: string;
  message?: { id?: string };
  type: number;
  guild_id?: string;
  channel_id?: string;
  member?: {
    user?: { id?: string; username?: string; global_name?: string | null };
    permissions?: string;
    roles?: string[];
    nick?: string | null;
  };
  user?: { id?: string; username?: string; global_name?: string | null };
  data?: {
    name?: string;
    custom_id?: string;
    options?: {
      name?: string;
      type?: number;
      value?: string | number | boolean;
      focused?: boolean;
    }[];
    components?: { components?: { custom_id?: string; value?: string }[] }[];
  };
};

type ResolvedPlayer = { version?: string; seasonId: string; seasonData: SeasonData; player: SeasonPlayer };
type ResolveError = { error: string; needsLink?: boolean };

async function resolvePlayer(
  admin: SupabaseClient,
  discordUserId: string,
  seasonId: string
): Promise<ResolvedPlayer | ResolveError> {
  const { data: link } = await admin
    .from("discord_links")
    .select("user_id")
    .eq("discord_user_id", discordUserId)
    .maybeSingle();

  if (!link) {
    return {
      error: "Your Discord account isn't linked yet. Click the button below to connect it, then try again.",
      needsLink: true,
    };
  }

  const { data: participant } = await admin
    .from("season_participants")
    .select("player_name")
    .eq("season_id", seasonId)
    .eq("user_id", link.user_id)
    .maybeSingle();

  if (!participant) {
    return { error: "You haven't claimed a team in this season yet -- do that on the site first." };
  }

  const { data: seasonRow, error: seasonError } = await admin
    .from("seasons")
    .select("user_id, season_data, updated_at")
    .eq("id", seasonId)
    .maybeSingle();

  if (seasonError || !seasonRow) {
    return { error: "Couldn't find that season." };
  }

  const seasonData = seasonRow.season_data as SeasonData;
  const player = seasonData.players.find(
    (p) => p.name.toLowerCase() === participant.player_name.toLowerCase()
  );

  if (!player) {
    return { error: "Couldn't match your claimed team to a player in this season." };
  }

  return { seasonId, seasonData, player, version: seasonRow.updated_at };
}

// Used by commands that aren't tied to a specific message/button (like
// /rta), so there's no seasonId to read from a custom_id. Instead, finds
// every season this Discord account's linked player has claimed a team in
// and uses whichever one was updated most recently -- in practice this app
// is run as one channel per active league, so that's the season currently
// being checked into.
async function resolveActiveSeasonForUser(
  admin: SupabaseClient,
  discordUserId: string
): Promise<ResolvedPlayer | ResolveError> {
  const { data: link } = await admin
    .from("discord_links")
    .select("user_id")
    .eq("discord_user_id", discordUserId)
    .maybeSingle();

  if (!link) {
    return {
      error: "Your Discord account isn't linked yet. Click the button below to connect it, then try again.",
      needsLink: true,
    };
  }

  const { data: participants } = await admin
    .from("season_participants")
    .select("season_id, player_name")
    .eq("user_id", link.user_id);

  if (!participants || participants.length === 0) {
    return { error: "You haven't claimed a team in any season yet -- do that on the site first." };
  }

  const { data: seasonRows, error: seasonError } = await admin
    .from("seasons")
    .select("id, season_data")
    .in(
      "id",
      participants.map((p) => p.season_id)
    )
    .order("updated_at", { ascending: false })
    .limit(1);

  const seasonRow = seasonRows?.[0];
  if (seasonError || !seasonRow) {
    return { error: "Couldn't find your season." };
  }

  const participant = participants.find((p) => p.season_id === seasonRow.id);
  const seasonData = seasonRow.season_data as SeasonData;
  const player = seasonData.players.find(
    (p) => p.name.toLowerCase() === participant?.player_name.toLowerCase()
  );

  if (!player) {
    return { error: "Couldn't match your claimed team to a player in this season." };
  }

  return { seasonId: seasonRow.id, seasonData, player };
}

async function resolveGenesisMatchupForThread(
  admin: SupabaseClient,
  threadId: string,
  onlySeason?: string
): Promise<
  | {
      seasonId: string;
      commissionerUserId: string;
      seasonData: SeasonData;
      matchup: NonNullable<SeasonData["genesisPicks"]>["matchups"][number];
    }
  | ResolveError
> {
  const query = admin.from("seasons").select("id, user_id, season_data");
  const { data: seasons, error: seasonError } = await (onlySeason
    ? query.eq("id", onlySeason)
    : query.order("updated_at", { ascending: false }));

  if (seasonError || !seasons?.length) {
    return { error: "Couldn't find the Genesis season for this game thread." };
  }

  for (const row of seasons) {
    const seasonData = row.season_data as SeasonData;
    const matchup = seasonData.genesisPicks?.matchups.find(
      (item) => item.threadId === threadId
    );
    if (!matchup) continue;

    return {
      seasonId: row.id,
      commissionerUserId: row.user_id as string,
      seasonData,
      matchup,
    };
  }

  return {
    error:
      "Use this command inside a Genesis PvP game thread. I couldn't match this channel to an active matchup.",
  };
}

async function resolveGenesisMatchupById(
  admin: SupabaseClient,
  seasonId: string,
  matchupId: string
): Promise<
  | {
      seasonId: string;
      version: string;
      commissionerUserId: string;
      seasonData: SeasonData;
      matchup: NonNullable<SeasonData["genesisPicks"]>["matchups"][number];
    }
  | ResolveError
> {
  const { data: seasonRow, error: seasonError } = await admin
    .from("seasons")
    .select("user_id, season_data, updated_at")
    .eq("id", seasonId)
    .maybeSingle();

  if (seasonError || !seasonRow) {
    return { error: "Couldn't find that Genesis season." };
  }

  const seasonData = seasonRow.season_data as SeasonData;
  const matchup = seasonData.genesisPicks?.matchups.find(
    (item) => item.id === matchupId
  );

  if (!matchup) {
    return { error: "That Genesis matchup could not be found." };
  }

  return {
    seasonId,
    version: seasonRow.updated_at,
    commissionerUserId: seasonRow.user_id as string,
    seasonData,
    matchup,
  };
}

async function resolveGenesisRoleIdForTeam(
  team: string,
  guildId: string | undefined,
  teamRoleMap?: Record<string, string>
) {
  const mappedRoleId = teamRoleMap?.[team];
  if (mappedRoleId) return mappedRoleId;
  if (!guildId) return undefined;

  const fallbackRoleIds = await resolveGenesisTeamRoleIds([team], guildId);
  return fallbackRoleIds[0];
}

function normalizePlayerIdentity(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

async function resolveGenesisWagerTeam(input: {
  admin: SupabaseClient;
  seasonId: string;
  seasonData: SeasonData;
  discordUserId: string;
  memberRoleIds: string[];
}) {
  const memberRoles = new Set(input.memberRoleIds);
  const mappedTeam = Object.entries(
    input.seasonData.discordTeamRoleIds || {}
  ).find(([, roleId]) => memberRoles.has(roleId))?.[0];
  if (mappedTeam) return mappedTeam;

  // Players who linked Discord to the website can still receive win bonuses
  // even when the commissioner has not mapped every Discord team role.
  const { data: link } = await input.admin
    .from("discord_links")
    .select("user_id")
    .eq("discord_user_id", input.discordUserId)
    .maybeSingle();
  if (!link?.user_id) return undefined;

  const { data: participant } = await input.admin
    .from("season_participants")
    .select("player_name")
    .eq("season_id", input.seasonId)
    .eq("user_id", link.user_id)
    .maybeSingle();
  if (!participant?.player_name) return undefined;

  const playerName = normalizePlayerIdentity(participant.player_name);
  return input.seasonData.players.find(
    (player) => normalizePlayerIdentity(player.name) === playerName
  )?.team;
}

async function authorizeGenesisMatchupRole(
  matchup: NonNullable<SeasonData["genesisPicks"]>["matchups"][number],
  guildId: string | undefined,
  memberRoleIds: string[] | undefined,
  teamRoleMap?: Record<string, string>
): Promise<
  | { ok: true; teamRoleIds: string[] }
  | { ok: false; error: string }
> {
  if (!guildId) {
    return {
      ok: false,
      error: "Genesis game controls can only be used inside the league Discord server.",
    };
  }

  const mappedAwayRoleId = teamRoleMap?.[matchup.awayTeam];
  const mappedHomeRoleId = teamRoleMap?.[matchup.homeTeam];
  const mappedRoleIds = [
    mappedAwayRoleId,
    mappedHomeRoleId,
  ].filter((value): value is string => Boolean(value));

  let teamRoleIds: string[];
  if (mappedRoleIds.length) {
    const fallbackNames = [
      !mappedAwayRoleId ? matchup.awayTeam : undefined,
      !mappedHomeRoleId ? matchup.homeTeam : undefined,
    ].filter((value): value is string => Boolean(value));
    const fallbackRoleIds = fallbackNames.length
      ? await resolveGenesisTeamRoleIds(fallbackNames, guildId)
      : [];

    teamRoleIds = [...new Set([...mappedRoleIds, ...fallbackRoleIds])];
  } else {
    teamRoleIds = [...new Set((matchup.teamRoleIds || []).filter(Boolean))];
    if (!teamRoleIds.length) {
      teamRoleIds = await resolveGenesisTeamRoleIds(
        [matchup.awayTeam, matchup.homeTeam],
        guildId
      );
    }
  }

  if (!teamRoleIds.length) {
    return {
      ok: false,
      error:
        "No Discord team roles are mapped for this matchup. Ask the commissioner to set the Team → Discord Role mapping on the season page.",
    };
  }

  const memberRoles = new Set(memberRoleIds || []);
  if (!teamRoleIds.some((roleId) => memberRoles.has(roleId))) {
    return {
      ok: false,
      error:
        "Only a member with one of the two mapped team roles in this matchup can use this game control.",
    };
  }

  return { ok: true, teamRoleIds };
}

async function isGenesisSeasonCommissioner(
  admin: SupabaseClient,
  commissionerUserId: string | undefined,
  discordUserId: string | undefined
) {
  if (!commissionerUserId || !discordUserId) return false;

  const { data: link } = await admin
    .from("discord_links")
    .select("discord_user_id")
    .eq("user_id", commissionerUserId)
    .maybeSingle();

  return link?.discord_user_id === discordUserId;
}

async function authorizeGenesisScheduleOrFinal(
  admin: SupabaseClient,
  matchup: NonNullable<SeasonData["genesisPicks"]>["matchups"][number],
  guildId: string | undefined,
  memberRoleIds: string[] | undefined,
  teamRoleMap: Record<string, string> | undefined,
  commissionerUserId: string | undefined,
  discordUserId: string | undefined
): Promise<
  | { ok: true; teamRoleIds: string[]; commissioner: boolean }
  | { ok: false; error: string }
> {
  if (
    await isGenesisSeasonCommissioner(
      admin,
      commissionerUserId,
      discordUserId
    )
  ) {
    const mappedAwayRoleId = teamRoleMap?.[matchup.awayTeam];
    const mappedHomeRoleId = teamRoleMap?.[matchup.homeTeam];
    const fallbackNames = [
      !mappedAwayRoleId ? matchup.awayTeam : undefined,
      !mappedHomeRoleId ? matchup.homeTeam : undefined,
    ].filter((value): value is string => Boolean(value));
    const fallbackRoleIds =
      guildId && fallbackNames.length
        ? await resolveGenesisTeamRoleIds(fallbackNames, guildId)
        : [];

    return {
      ok: true,
      commissioner: true,
      teamRoleIds: [
        ...new Set(
          [
            mappedAwayRoleId,
            mappedHomeRoleId,
            ...(matchup.teamRoleIds || []),
            ...fallbackRoleIds,
          ].filter((value): value is string => Boolean(value))
        ),
      ],
    };
  }

  const roleAuth = await authorizeGenesisMatchupRole(
    matchup,
    guildId,
    memberRoleIds,
    teamRoleMap
  );
  if (!roleAuth.ok) {
    return {
      ok: false,
      error:
        "Only one of the two matchup players or the season commissioner can use this game control.",
    };
  }

  return {
    ...roleAuth,
    commissioner: false,
  };
}

function respondToResolveError(resolved: ResolveError) {
  return resolved.needsLink ? ephemeralNeedsLink(resolved.error) : ephemeral(resolved.error);
}

// Shared by the "I'm Ready" button and the /rta slash command.
async function markPlayerReady(
  admin: SupabaseClient,
  seasonId: string,
  seasonData: SeasonData,
  player: SeasonPlayer,
  version?: string
) {
  const week = seasonData.currentWeek;
  const snapshot = currentDynastyWeek(seasonData, seasonData.periodLabel?.trim() || formatWeekLabel(week));
  const game = snapshot?.games.find(g => g.away === player.team || g.home === player.team);
  const detail = game && snapshot
    ? "\n" + gameLine(game) + " · synced <t:" + Math.floor(Date.parse(snapshot.syncedAt)/1000) + ":R>" : "";
  const alreadyReady = (seasonData.readyPlayerIdsByWeek[week] ?? []).includes(player.id);

  if (alreadyReady) {
    return ephemeral(
      `You're already marked ready for ${periodHeading(seasonData.periodLabel, week, seasonData.seasonYear)}.` + detail
    );
  }

  if (seasonId === genesisRoom && cpuAt(seasonData, player.team, week)) {
    return ephemeral("This team is on autopilot and does not need to check in.");
  }
  const nextSeasonData = withPlayerMarkedReady(seasonData, player.id, week);

  const { error: updateError } = await saveSeason(admin, seasonId, nextSeasonData, undefined, version);

  if (updateError) {
    return ephemeral("Couldn’t save your check-in. Check the current week and try /rta again.");
  }

  if (seasonId === genesisRoom && memberRelease()) {
    after(async () => {
      const result = await postReady(admin, nextSeasonData, player.id);
      if (result === "pending") console.warn("Genesis Discord check-in notice deferred");
    });
  }
  return ephemeral(
    `✅ ${player.team || player.name} is ready to advance for ${periodHeading(nextSeasonData.periodLabel, week, nextSeasonData.seasonYear)}.` + detail
  );
}

function validGenesisStreamUrl(raw: string) {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;

    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const allowed =
      host === "youtube.com" ||
      host.endsWith(".youtube.com") ||
      host === "youtu.be" ||
      host === "twitch.tv" ||
      host.endsWith(".twitch.tv");

    return allowed ? url.toString() : null;
  } catch {
    return null;
  }
}

async function postGenesisStreamStartAnnouncement(input: {
  threadId: string;
  discordUserId: string;
  streamUrl: string;
  pickCount: number;
  pin: boolean | undefined;
}) {
  const botToken = process.env.DISCORD_BOT_TOKEN?.trim();
  const failed = "The stream was saved, but I couldn’t confirm the Discord post. Check the thread and paste the link if missing.";
  if (!botToken || !snowflake(input.threadId)) return failed;

  const response = await fetch(
    `https://discord.com/api/v10/channels/${input.threadId}/messages`,
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
      headers: {
        Authorization: `Bot ${botToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        content: [
          `📺 <@${input.discordUserId}> posted the game stream: ${input.streamUrl}`,
          streamHeader,
          `**${input.pickCount}** pick${input.pickCount === 1 ? "" : "s"} locked in. No additional picks will be accepted.`,
        ].join("\n"),
        allowed_mentions: { users: [input.discordUserId], parse: [] },
      }),
    }
  ).catch(() => null);
  if (!response?.ok) {
    console.warn("Genesis stream announcement failed", response?.status ?? "network");
    return failed;
  }
  if (input.pin === undefined) return "📺 Stream posted. I couldn’t check the auto-pin setting.";
  if (!input.pin) return "📺 Stream posted. Media syncing is off.";
  // Pin only the new public message, never the private interaction receipt.
  const posted = await response.json().catch(() => null);
  try {
    if (!snowflake(posted?.id) || posted.channel_id !== input.threadId)
      throw Error("invalid message");
    await pinMedia(input.threadId, posted.id);
    return "📌 Stream posted and pinned.";
  } catch (error) {
    const reason = error instanceof Error && /^pin status \d+$/.test(error.message)
      ? error.message : "unconfirmed";
    console.warn("Genesis stream pin failed", reason);
    return reason === "pin status 403"
      ? "📺 Stream posted. Discord denied the pin. Ask the commissioner to check Pin Messages."
      : "📺 Stream posted. I couldn’t confirm the pin.";
  }
}

export const maxDuration = 60;

export async function POST(request: Request) {
  const publicKey = process.env.DISCORD_PUBLIC_KEY;
  if (!publicKey) {
    return NextResponse.json({ error: "DISCORD_PUBLIC_KEY not configured" }, { status: 501 });
  }

  const signature = request.headers.get("x-signature-ed25519");
  const timestamp = request.headers.get("x-signature-timestamp");
  const rawBody = await request.text();

  if (!signature || !timestamp || !verifyDiscordSignature(publicKey, signature, timestamp, rawBody)) {
    return NextResponse.json({ error: "Invalid request signature" }, { status: 401 });
  }

  const interaction: DiscordInteraction = JSON.parse(rawBody);

  // Discord PINGs this endpoint to verify it before letting it be saved
  // as the Interactions Endpoint URL in the Developer Portal.
  if (interaction.type === 1) {
    return NextResponse.json({ type: 1 });
  }

  // Date autocomplete for /schedule and /kickoff. Discord still accepts any
  // manually entered date; these are simply fast, clickable suggestions.
  if (
    interaction.type === 4 &&
    (interaction.data?.name === "kickoff" || interaction.data?.name === "schedule")
  ) {
    const focused = interaction.data.options?.find((option) => option.focused);
    if (focused?.name === "date") {
      const selectedTimeZone = interaction.data.options?.find(
        (option) => option.name === "timezone"
      )?.value;
      const timeZone =
        typeof selectedTimeZone === "string" &&
        GENESIS_KICKOFF_TIME_ZONES.has(selectedTimeZone)
          ? selectedTimeZone
          : "America/New_York";
      const query = typeof focused.value === "string" ? focused.value : "";
      return NextResponse.json({
        type: 8,
        data: { choices: kickoffDateAutocomplete(timeZone, query) },
      });
    }
    return NextResponse.json({ type: 8, data: { choices: [] } });
  }

  // The signature is verified above. Don't wait for Discord or database
  // round trips to acknowledge a check-in or completed score form.
  const kind = receiptKind(interaction);
  if (kind) {
    const target = receiptTarget(interaction, timestamp);
    if (!target) return ephemeral("This request expired. Please try again.");
    after(() => finishReceipt(kind, target, () => dispatch(interaction, timestamp)));
    return NextResponse.json({ type: 5, data: { flags: 64 } });
  }
  return dispatch(interaction, timestamp);
}

async function dispatch(interaction: DiscordInteraction, timestamp: string) {
  const discordUser = interaction.member?.user ?? interaction.user;
  const discordUserId = discordUser?.id;
  const discordUsername = discordUser?.username;
  // In a guild interaction Discord includes the member's server nickname.
  // Keep that league-facing name with the pick instead of exposing the
  // account username; global display name is the next-best fallback.
  const discordDisplayName =
    interaction.member?.nick?.trim() ||
    discordUser?.global_name?.trim() ||
    discordUsername ||
    "Discord user";

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: "Server not configured" }, { status: 501 });
  }
  const admin = createClient(supabaseUrl, serviceRoleKey);

  const botCommand=interaction.type===2?interaction.data?.name||"":"";
  const key=gate(botCommand,interaction.data?.custom_id||"");
  const extra=["profile","h2h","matchup","rules","report"].includes(botCommand);
  if(extra && (!memberRelease()||interaction.guild_id!==botServer||interaction.application_id!==genesisBotId||!botUserId(interaction.member?.user?.id)))
    return ephemeral("Use this command in Genesis Dynasty.");
  let pinStream: boolean | undefined;
  if(key&&interaction.guild_id===botServer&&interaction.application_id===genesisBotId){
    try {
      const state=await botConfig(admin);
      pinStream = state.options.media;
      if(!state.options[key])return ephemeral("The commissioner has paused this feature.");
      if(extra&&discordUserId)return ephemeral((await botReply(admin,botCommand,discordUserId,interaction)).slice(0,1950));
    }catch{
      if(extra)return ephemeral("Genesis could not confirm that request. Check your status before retrying.");
      console.warn("Genesis command preferences unavailable");
    }
  }

  // Acknowledge immediately, then do Discord membership checks and the
  // version-guarded room write without racing Discord’s response deadline.
  function kickoffResponse(
    action: "agreed" | "confirm" | "decline" | "propose" | "zone",
    revision?: string,
    message?: string,
    time?: KickoffTime,
    code?: string
  ) {
    const { id: eventId, token, guild_id: guild, channel_id: thread, application_id: app } = interaction;
    if (!memberRelease() || !snowflake(app) || app !== process.env.DISCORD_APPLICATION_ID?.trim() ||
        !snowflake(eventId) || !snowflake(guild) || !snowflake(thread) ||
        !snowflake(discordUserId) || !token || !/^[a-zA-Z0-9._=-]+$/.test(token) ||
        !timestamp || !(Math.abs(Date.now() - Number(timestamp) * 1000) < 300000))
      return ephemeral("Use the latest kickoff card in the league matchup thread.");
    const user = discordUserId;
    after(async () => {
      const content = await handleKickoff(admin, {
        eventId, user, guild, thread, action, revision, message, time, code, roles: interaction.member?.roles,
      }).catch(() => "Could not verify this kickoff. Check the thread and try again.");
      const response = await fetch("https://discord.com/api/v10/webhooks/" + app + "/" + token + "/messages/@original", {
        method: "PATCH", redirect: "error", signal: AbortSignal.timeout(4000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
      }).catch(() => null);
      if (!response?.ok) console.warn("Genesis private kickoff reply unavailable");
    });
    return NextResponse.json({ type: 5, data: { flags: 64 } });
  }

  const control = interaction.data?.custom_id;
  if (control?.startsWith("history:")) {
    const kind = historyKind(control);
    if (!kind || !memberRelease() || interaction.guild_id !== historyChannel.guild ||
        interaction.channel_id !== historyChannel.id || !snowflake(interaction.id) ||
        interaction.application_id !== process.env.DISCORD_APPLICATION_ID?.trim() ||
        !snowflake(discordUserId) || !interaction.member ||
        !(Math.abs(Date.now() - Number(timestamp) * 1000) < 300000)) {
      return ephemeral("Use the buttons in #history-submissions on the Genesis server.");
    }
    if (interaction.type === 3) return NextResponse.json(historyForm(kind));
    if (interaction.type !== 5 || !interaction.data) return ephemeral("Open a new history form.");
    const reply = await submitHistory(admin,discordUserId,interaction.id,kind,interaction.data as SubmissionData);
    return reply.link ? ephemeralNeedsLink(reply.content) : ephemeral(reply.content);
  }
  if (memberRelease() && typeof control === "string" && control.startsWith("gko:")) {
    const [, action, revision, origin] = control.split(":");
    const message = interaction.message?.id;
    if (!snowflake(revision) || !interaction.guild_id) return ephemeral("Use the latest kickoff card.");
    if (interaction.type === 3 && snowflake(message)) {
      if (action === "change") return NextResponse.json({
        type: 9, data: {
          custom_id: "gko:offer:" + revision + ":" + message,
          title: "Suggest another kickoff",
          components: [{ type: 1, components: [{
            type: 4, custom_id: "time", label: "Day and time (zone optional)",
            style: 1, placeholder: "Tomorrow 8:30 PM CT", required: true, max_length: 80,
          }] }],
        },
      });
      if (/^zone[ECMP]T$/.test(action)) return kickoffResponse("zone", revision, message, undefined, action.slice(4));
      if (action === "confirm" || action === "decline" || action === "agreed")
        return kickoffResponse(action, revision, message);
    }
    if (interaction.type === 5 && action === "offer" && snowflake(origin) && (!message || origin === message)) {
      const value = interaction.data?.components?.flatMap(r => r.components ?? []).find(c => c.custom_id === "time")?.value;
      const time = parseKickoffChat(value ?? "", Date.now());
      if (!time) return ephemeral("Enter one future time, like tomorrow 830, 9 PM ET or in 30 mins. For a date, use /schedule.");
      return kickoffResponse("propose", revision, origin, time);
    }
    return ephemeral("Use the latest kickoff card in the matchup thread.");
  }

  // Slash command: /link
  if (interaction.type === 2 && interaction.data?.name === "link") {
    return createLinkToken(admin, discordUserId, discordUsername);
  }

  // Slash command: /rta -- same effect as clicking "I'm Ready", but doesn't
  // require the message with the button to still be visible/scrolled to.
  if (interaction.type === 2 && interaction.data?.name === "rta") {
    if (!discordUserId) return ephemeral("Couldn't identify your Discord account.");

    const genesis = memberRelease();
    if (genesis && (!interaction.guild_id || interaction.guild_id !== await leagueServer())) {
      return ephemeral("Use /rta in the Genesis league server.");
    }
    const resolved = genesis
      ? await resolvePlayer(admin, discordUserId, genesisRoom)
      : await resolveActiveSeasonForUser(admin, discordUserId);
    if ("error" in resolved) return respondToResolveError(resolved);

    return markPlayerReady(admin, resolved.seasonId, resolved.seasonData, resolved.player, resolved.version);
  }

  // Slash commands: /kickoff or /schedule <date> <time> <timezone>
  // Genesis uses the same two-team vote as chat. The legacy command stays direct.
  if (
    interaction.type === 2 &&
    (interaction.data?.name === "kickoff" ||
      interaction.data?.name === "schedule")
  ) {
    if (!discordUserId) {
      return ephemeral("Couldn't identify your Discord account.");
    }
    if (!interaction.channel_id) {
      return ephemeral(
        `Use /${interaction.data?.name || "schedule"} inside the Genesis PvP game thread.`
      );
    }

    const rawDate = interaction.data.options?.find(
      (option) => option.name === "date"
    )?.value;
    const rawTime = interaction.data.options?.find(
      (option) => option.name === "time"
    )?.value;
    const rawTimeZone = interaction.data.options?.find(
      (option) => option.name === "timezone"
    )?.value;

    const timeZone =
      typeof rawTimeZone === "string" &&
      GENESIS_KICKOFF_TIME_ZONES.has(rawTimeZone)
        ? rawTimeZone
        : null;
    const date =
      typeof rawDate === "string" && timeZone
        ? parseKickoffDate(rawDate, timeZone)
        : null;
    const time =
      typeof rawTime === "string" ? parseKickoffTime(rawTime) : null;

    if (!timeZone) {
      return ephemeral("Choose a kickoff time zone from the list.");
    }
    if (!date) {
      return ephemeral(
        "Choose Today or Tomorrow, or enter the kickoff date as YYYY-MM-DD or M/D/YYYY."
      );
    }
    if (!time) {
      return ephemeral(
        "Enter the kickoff time as HH:MM (24-hour) or H:MM AM/PM."
      );
    }
    if (memberRelease()) {
      const proposal = localKickoff(date, time, timeZone);
      if (!proposal || Date.parse(proposal.at) <= Date.now())
        return ephemeral("Choose a future time that occurs once in the selected time zone.");
      return kickoffResponse("propose", undefined, undefined, proposal);
    }
    const resolved = await resolveGenesisMatchupForThread(
      admin,
      interaction.channel_id
    );
    if ("error" in resolved) return respondToResolveError(resolved);

    const {
      seasonId,
      commissionerUserId,
      seasonData,
      matchup,
    } = resolved;
    const roleAuth = await authorizeGenesisScheduleOrFinal(
      admin,
      matchup,
      interaction.guild_id,
      interaction.member?.roles,
      seasonData.discordTeamRoleIds,
      commissionerUserId,
      discordUserId
    );
    if (!roleAuth.ok) return ephemeral(roleAuth.error);

    const picksState = seasonData.genesisPicks;
    if (!picksState) {
      return ephemeral("That Genesis matchup could not be found.");
    }

    if (matchup.status === "locked") {
      return ephemeral("🔒 This game has already started and Genesis picks are closed.");
    }
    if (matchup.status === "settled") {
      return ephemeral("This Genesis matchup is already final.");
    }
    if (matchup.status === "voided") {
      return ephemeral("🚫 This Genesis matchup was voided for an Auto Sim or Force Win.");
    }

    const scheduledKickoffAt = zonedKickoffToIso(
      `${date}T${time}`,
      timeZone
    );
    if (!scheduledKickoffAt) {
      return ephemeral(
        "That kickoff is invalid in the selected time zone. Check the date/time, especially around daylight-saving changes."
      );
    }

    const kickoffChanged =
      matchup.scheduledKickoffAt !== scheduledKickoffAt ||
      matchup.scheduledKickoffTimeZone !== timeZone;

    const scheduledMatchup = {
      ...matchup,
      scheduledKickoffAt,
      scheduledKickoffTimeZone: timeZone,
      teamRoleIds: roleAuth.teamRoleIds,
      autoLockAtKickoff: matchup.autoLockAtKickoff !== false,
      kickoffReminderSentAt: kickoffChanged
        ? undefined
        : matchup.kickoffReminderSentAt,
    };

    const schedule = await syncGenesisKickoffScheduleMessage(scheduledMatchup);
    const nextSeasonData: SeasonData = {
      ...seasonData,
      genesisPicks: {
        ...picksState,
        matchups: picksState.matchups.map((item) =>
          item.id === matchup.id ? schedule.matchup : item
        ),
      },
    };

    const { error: updateError } = await saveSeason(admin, seasonId, nextSeasonData);

    if (updateError) {
      return ephemeral("Couldn't save the kickoff time. Try again.");
    }

    const unix = Math.floor(new Date(scheduledKickoffAt).getTime() / 1000);
    return ephemeral(
      [
        `✅ Kickoff scheduled for <t:${unix}:F> (<t:${unix}:R>).`,
        `Entered as **${formatKickoffInZone(scheduledKickoffAt, timeZone)}**.`,
        schedule.matchup.autoLockAtKickoff === false
          ? "Genesis will stay open until /stream or a commissioner lock."
          : "Genesis will automatically lock at kickoff if the game has not already been started with /stream.",
        ...(schedule.warning
          ? [`Discord schedule warning: ${schedule.warning}`]
          : []),
      ].join("\n")
    );
  }

  if (interaction.type === 2 && interaction.data?.name === "nominate") {
    const { guild_id: guild, channel_id: thread, id: event } = interaction;
    if (!memberRelease() || !guild || !thread || !event || !discordUserId ||
        guild !== await leagueServer() || !snowflake(thread) || !snowflake(event) ||
        !snowflake(discordUserId)) return ephemeral("Use /nominate in your Genesis PvP game thread.");
    const when = interaction.data.options?.find(o => o.name === "when")?.value;
    const play = interaction.data.options?.find(o => o.name === "play")?.value;
    if (typeof when !== "string" || !when.trim() || typeof play !== "string" || !play.trim())
      return ephemeral("Enter the game clock or video timestamp and a description of the play.");

    const resolved = await resolveGenesisMatchupForThread(
      admin,
      thread,
      genesisRoom
    );
    if ("error" in resolved) return respondToResolveError(resolved);

    const auth = await authorizeGenesisScheduleOrFinal(
      admin,
      resolved.matchup,
      interaction.guild_id,
      interaction.member?.roles,
      resolved.seasonData.discordTeamRoleIds,
      resolved.commissionerUserId,
      discordUserId
    );
    if (!auth.ok) return ephemeral(auth.error);

    const m = resolved.matchup;
    if (m.status === "voided") return ephemeral("This matchup has been voided.");
    const failure = "I couldn’t confirm a private DM. Send the play directly to the commissioner.";
    if (!resolved.commissionerUserId) return ephemeral(failure);
    const {data: owner, error} = await admin.from("discord_links")
      .select("discord_user_id").eq("user_id", resolved.commissionerUserId).maybeSingle();
    if (error || !owner?.discord_user_id) return ephemeral(failure);
    const period = m.stage?.trim() || (m.seasonWeek ? "Week " + (m.seasonWeek - 1) : "");
    const ok = await sendPlayRequest({
      guild, thread, event, recipient: owner.discord_user_id, sender: discordUserId,
      displayName: discordDisplayName, when, play,
      game: [m.awayTeam + " @ " + m.homeTeam, period, m.seasonYear].filter(Boolean).join(" · "),
    }, process.env.DISCORD_BOT_TOKEN?.trim() || "");
    return ephemeral(ok ? "✅ Sent privately to the commissioner for review. Remember /final if the score is missing." : failure);
  }

  // Slash command: /final
  // Opens the same score form used by the thread button. Matchup players and
  // the season commissioner can submit or correct the score.
  if (interaction.type === 2 && interaction.data?.name === "final") {
    if (!discordUserId) {
      return ephemeral("Couldn't identify your Discord account.");
    }
    if (!interaction.channel_id) {
      return ephemeral("Use /final inside the Genesis PvP game thread.");
    }

    const resolved = await resolveGenesisMatchupForThread(
      admin,
      interaction.channel_id,
      memberRelease() ? genesisRoom : undefined
    );
    if ("error" in resolved) return respondToResolveError(resolved);

    const auth = await authorizeGenesisScheduleOrFinal(
      admin,
      resolved.matchup,
      interaction.guild_id,
      interaction.member?.roles,
      resolved.seasonData.discordTeamRoleIds,
      resolved.commissionerUserId,
      discordUserId
    );
    if (!auth.ok) return ephemeral(auth.error);

    if (resolved.matchup.status === "voided") {
      return ephemeral(
        "🚫 This Genesis matchup was voided, so no final score is needed for Genesis grading."
      );
    }

    return genesisFinalScoreModal(resolved.seasonId, resolved.matchup);
  }

  // Slash command: /stream <YouTube/Twitch URL>
  // May be run by the season commissioner or one of the two matchup players
  // inside that game's thread. Posting the link immediately locks all picks.
  if (interaction.type === 2 && interaction.data?.name === "stream") {
    if (!discordUserId) {
      return ephemeral("Couldn't identify your Discord account.");
    }
    if (!interaction.channel_id) {
      return ephemeral("Use /stream inside the Genesis PvP game thread.");
    }

    const rawLink = interaction.data.options?.find(
      (option) => option.name === "link"
    )?.value;
    const streamUrl =
      typeof rawLink === "string" ? validGenesisStreamUrl(rawLink) : null;

    if (!streamUrl) {
      return ephemeral("Use a valid YouTube or Twitch stream link.");
    }

    const resolved = await resolveGenesisMatchupForThread(
      admin,
      interaction.channel_id
    );
    if ("error" in resolved) return respondToResolveError(resolved);

    const {
      seasonId,
      commissionerUserId,
      seasonData,
      matchup,
    } = resolved;
    const roleAuth = await authorizeGenesisScheduleOrFinal(
      admin,
      matchup,
      interaction.guild_id,
      interaction.member?.roles,
      seasonData.discordTeamRoleIds,
      commissionerUserId,
      discordUserId
    );
    if (!roleAuth.ok) return ephemeral(roleAuth.error);

    const picksState = seasonData.genesisPicks;
    if (!picksState) {
      return ephemeral("That Genesis matchup could not be found.");
    }

    if (matchup.status === "locked") {
      return ephemeral("🔒 Genesis picks are already closed for this game.");
    }
    if (matchup.status === "settled") {
      return ephemeral("This Genesis matchup is already final.");
    }
    if (matchup.status === "voided") {
      return ephemeral("🚫 This Genesis matchup was voided for an Auto Sim or Force Win.");
    }

    const lockedAt = new Date().toISOString();
    const nextMatchups = picksState.matchups.map((item) =>
      item.id === matchup.id
        ? {
            ...item,
            teamRoleIds: roleAuth.teamRoleIds,
            watch: { since: Date.parse(lockedAt), ...item.watch, stream: { url: streamUrl, at: Date.parse(lockedAt) } },
            status: "locked" as const,
            lockedAt,
          }
        : item
    );

    let nextSeasonData: SeasonData = {
      ...seasonData,
      genesisPicks: {
        ...picksState,
        matchups: nextMatchups,
      },
    };

    const lockedSummaryMatchup = nextMatchups.find(
      (item) => item.id === matchup.id
    )!;
    const pickSummary = await syncGenesisPickSummary(lockedSummaryMatchup);
    if (
      pickSummary.matchup.pickSummaryMessageId !==
      lockedSummaryMatchup.pickSummaryMessageId
    ) {
      nextSeasonData = {
        ...nextSeasonData,
        genesisPicks: {
          ...nextSeasonData.genesisPicks!,
          matchups: nextMatchups.map((item) =>
            item.id === matchup.id ? pickSummary.matchup : item
          ),
        },
      };
    }

    const lockedButtonMatchup = nextSeasonData.genesisPicks?.matchups.find(
      (item) => item.id === matchup.id
    );
    if (lockedButtonMatchup) {
      await syncGenesisStarterButtons(seasonId, lockedButtonMatchup);
    }

    const leaderboard = await syncGenesisLeaderboard(nextSeasonData);
    const syncedSeasonData = leaderboard.seasonData;

    const { error: updateError } = await saveSeason(admin, seasonId, syncedSeasonData);

    if (updateError) {
      return ephemeral("Couldn't lock Genesis picks. Try again.");
    }

    const pickCount = Object.keys(matchup.picks || {}).length;
    const announcement = await postGenesisStreamStartAnnouncement({
      threadId: matchup.threadId,
      discordUserId,
      streamUrl,
      pin: pinStream,
      pickCount,
    });

    return ephemeral(
      `${announcement} 🔒 Genesis picks are now closed with ${pickCount} pick${pickCount === 1 ? "" : "s"} locked in.${
        leaderboard.warning
          ? ` Leaderboard warning: ${leaderboard.warning}`
          : " #genesis-picks updated."
      }`
    );
  }

  // Button click
  if (interaction.type === 3 && typeof interaction.data?.custom_id === "string") {
    const customId = interaction.data.custom_id;

    if(customId.startsWith("gr:")) return discordRuling(admin,discordUserId ?? "",interaction.guild_id ?? "",interaction.channel_id ?? "",interaction.message?.id ?? "",customId);
    if(customId.startsWith("film:")){
      if(!memberRelease()||!discordUserId||!interaction.channel_id||!interaction.guild_id||interaction.guild_id!==await leagueServer())return ephemeral("Use the original Genesis ballot.")
      const resolved=await resolvePlayer(admin,discordUserId,genesisRoom)
      if("error" in resolved)return respondToResolveError(resolved)
      const [,bid,id]=customId.split(":")
      const voter=active(resolved.seasonData,resolved.player.name)
      try{
        const selected=await editFilm(s=>castFilmVote(s,bid,id,voter,Date.now(),interaction.channel_id,resolved.seasonData))
        return ephemeral("Vote saved for "+selected.team+". Vote again to change your selection before closing.")
      }catch(e){return ephemeral(e instanceof FilmError?e.message:"Unable to save your vote. Please retry.")}
    }
    if (customId === "link_account") {
      return createLinkToken(admin, discordUserId, discordUsername);
    }

    if (customId.startsWith("pvp:")) {
      const [, action, gameId, token] = customId.split(":");
      if (
        !discordUserId ||
        !interaction.guild_id ||
        !memberRelease() ||
        interaction.guild_id !== (await leagueServer())
      )
        return ephemeral("Use this control in the Genesis game thread.");
      const resolved = await resolveGenesisMatchupById(
        admin,
        genesisRoom,
        gameId,
      );
      if ("error" in resolved) return respondToResolveError(resolved);
      if (resolved.matchup.threadId !== interaction.channel_id)
        return ephemeral("Use the original game thread.");
      const auth = await authorizeGenesisScheduleOrFinal(
        admin,
        resolved.matchup,
        interaction.guild_id,
        interaction.member?.roles,
        resolved.seasonData.discordTeamRoleIds,
        resolved.commissionerUserId,
        discordUserId,
      );
      if (!auth.ok) return ephemeral(auth.error);
      const row = await readWagerRoom(admin);
      const game = row?.season_data.genesisPicks?.matchups.find(
        (m) => m.id === gameId && m.threadId === interaction.channel_id,
      );
      if (
        !row ||
        !game ||
        game.awayTeam !== resolved.matchup.awayTeam ||
        game.homeTeam !== resolved.matchup.homeTeam
      )
        return ephemeral("The matchup changed. Refresh the game thread.");
      if (action === "report") {
        const hold = reportDisconnect(row.season_data,game);
        if (!hold) return ephemeral("This game already has a report or final. Contact the commissioner for review.");
        if (!(await replaceGameRoom(admin,row,hold))) return ephemeral("Game changed. Check the thread and try again.");
        return ephemeral("Disconnect reported to the commissioner inbox. Picks are locked and grading is paused. Please share proof in this thread.");
      }
      const next = respondToPrompt(
        row.season_data,
        game,
        action,
        token,
        Date.now(),
      );
      if (!next) return ephemeral("That prompt is no longer active.");
      if (!(await replaceGameRoom(admin, row, next)))
        return ephemeral("The game changed. Check the latest score and retry.");
      const paused = action === "delay";
      const note = paused
        ? "Game delayed. Picks stay closed. Automatic grading is paused until Resume Game or a manual final."
        : action === "wait"
          ? "Still playing. Genesis will check again in 30 minutes if no result arrives."
          : "Game resumed. Picks stay closed. Genesis will check for the final.";
      return NextResponse.json({
        type: 7,
        data: {
          content: `**${game.awayTeam} vs. ${game.homeTeam}** · ${note}`,
          components: paused ? promptButtons(game, true) : [],
          allowed_mentions: { parse: [] },
        },
      });
    }

    if (customId.startsWith("genesis_final_score:")) {
      if (!discordUserId) {
        return ephemeral("Couldn't identify your Discord account.");
      }

      const parts = customId.split(":");
      const seasonId = parts[1];
      const matchupId = parts[2];
      if (!seasonId || !matchupId) {
        return ephemeral("That Genesis final-score button is invalid.");
      }

      const resolved = await resolveGenesisMatchupById(
        admin,
        seasonId,
        matchupId
      );
      if ("error" in resolved) return respondToResolveError(resolved);

      const matchup = resolved.matchup;
      const roleAuth = await authorizeGenesisScheduleOrFinal(
        admin,
        matchup,
        interaction.guild_id,
        interaction.member?.roles,
        resolved.seasonData.discordTeamRoleIds,
        resolved.commissionerUserId,
        discordUserId
      );
      if (!roleAuth.ok) return ephemeral(roleAuth.error);

      if (matchup.status === "voided") {
        return ephemeral("🚫 This Genesis matchup was voided, so no final score is needed for Genesis grading.");
      }

      return genesisFinalScoreModal(seasonId, matchup);
    }

    if (customId.startsWith("genesis_stream:")) {
      if (!discordUserId) {
        return ephemeral("Couldn't identify your Discord account.");
      }

      const parts = customId.split(":");
      const seasonId = parts[1];
      const matchupId = parts[2];
      if (!seasonId || !matchupId) {
        return ephemeral("That Genesis stream button is invalid.");
      }

      const resolved = await resolveGenesisMatchupById(
        admin,
        seasonId,
        matchupId
      );
      if ("error" in resolved) return respondToResolveError(resolved);

      const matchup = resolved.matchup;
      const roleAuth = await authorizeGenesisScheduleOrFinal(
        admin,
        matchup,
        interaction.guild_id,
        interaction.member?.roles,
        resolved.seasonData.discordTeamRoleIds,
        resolved.commissionerUserId,
        discordUserId
      );
      if (!roleAuth.ok) return ephemeral(roleAuth.error);

      if (matchup.status === "locked") {
        return ephemeral("🔒 Genesis picks are already closed for this game.");
      }
      if (matchup.status === "settled") {
        return ephemeral("This Genesis matchup is already final.");
      }
      if (matchup.status === "voided") {
        return ephemeral("🚫 This Genesis matchup was voided for an Auto Sim or Force Win.");
      }

      return NextResponse.json({
        type: 9,
        data: {
          custom_id: `genesis_stream_modal:${seasonId}:${matchupId}`,
          title: "Post Stream & Start Game",
          components: [
            {
              type: 1,
              components: [
                {
                  type: 4,
                  custom_id: "stream_url",
                  label: "YouTube or Twitch stream URL",
                  style: 1,
                  required: true,
                  min_length: 8,
                  max_length: 400,
                  placeholder: "https://youtube.com/... or https://twitch.tv/...",
                },
              ],
            },
          ],
        },
      });
    }

    if (customId.startsWith("genesis_pick:")) {
      if (!discordUserId) {
        return ephemeral("Couldn't identify your Discord account.");
      }

      const parts = customId.split(":");
      const seasonId = parts[1];
      const matchupId = parts[2];
      const rawSide = parts[3];

      if (
        !seasonId ||
        !matchupId ||
        (rawSide !== "away" && rawSide !== "home")
      ) {
        return ephemeral("That Genesis pick button is invalid.");
      }

      const side: "away" | "home" = rawSide;

      const { data: seasonRow, error: seasonError } = await admin
        .from("seasons")
        .select("season_data")
        .eq("id", seasonId)
        .maybeSingle();

      if (seasonError || !seasonRow) {
        return ephemeral("Couldn't find that Genesis season.");
      }

      const seasonData = seasonRow.season_data as SeasonData;
      const picksState = seasonData.genesisPicks;
      const matchup = picksState?.matchups.find((item) => item.id === matchupId);

      if (!picksState || !matchup) {
        return ephemeral("That Genesis matchup could not be found.");
      }

      if (matchup.status === "locked") {
        return ephemeral("🔒 Picks are closed because this game has started.");
      }
      if (matchup.status === "settled") {
        return ephemeral("Picks are closed because this matchup is already final.");
      }
      if (matchup.status === "voided") {
        return ephemeral("🚫 This Genesis line was voided; picks do not count.");
      }

      const [awayTeamRoleId, homeTeamRoleId] = await Promise.all([
        resolveGenesisRoleIdForTeam(
          matchup.awayTeam,
          interaction.guild_id,
          seasonData.discordTeamRoleIds
        ),
        resolveGenesisRoleIdForTeam(
          matchup.homeTeam,
          interaction.guild_id,
          seasonData.discordTeamRoleIds
        ),
      ]);
      const memberRoles = new Set(interaction.member?.roles || []);
      const isMatchupParticipant =
        Boolean(awayTeamRoleId && memberRoles.has(awayTeamRoleId)) ||
        Boolean(homeTeamRoleId && memberRoles.has(homeTeamRoleId));

      if (isMatchupParticipant) {
        return ephemeral(
          `🚫 You can't make a Genesis pick on **${matchup.awayTeam} vs. ${matchup.homeTeam}** because your team is playing in this matchup.`
        );
      }

      const previous = matchup.picks[discordUserId];
      const shared = seasonId === genesisRoom && memberRelease();
      if (shared && (interaction.channel_id !== matchup.threadId || wagerClosed(seasonData,matchup))) {
        return ephemeral("Picks are closed or unavailable for this game.");
      }
      if (previous) {
        const previousTeam =
          previous.side === "away" ? matchup.awayTeam : matchup.homeTeam;
        const previousLine =
          previous.lockedPrice?.points ?? (previous.side === "away" ? matchup.awayLine : -matchup.awayLine);
        const previousLineText =
          previousLine === 0
            ? "PK"
            : `${previousLine > 0 ? "+" : ""}${previousLine.toFixed(1)}`;

        return ephemeral(
          `🔒 Your Genesis pick is already locked: **${previousTeam} ${previousLineText}**${previous.wager ? " for **$" + previous.wager + "**" : ""}. Your side and amount are final.`
        );
      }

      const team = side === "away" ? matchup.awayTeam : matchup.homeTeam;
      const signedLine = side === "away" ? matchup.awayLine : -matchup.awayLine;
      const lineText =
        signedLine === 0
          ? "PK"
          : `${signedLine > 0 ? "+" : ""}${signedLine.toFixed(1)}`;

      return genesisPickWagerModal({
        seasonId,
        matchupId,
        side,
        team,
        lineText,
        quote: shared ? { line: matchup.awayLine } : undefined,
        availableBankroll: wagerLimit(seasonData, discordUserId),
      });
    }

    if (customId === "create_pvp_thread") {
      if (!interaction.guild_id) {
        return ephemeral("PvP threads can only be created inside the server.");
      }
      if (!hasThreadManagementPermission(interaction.member?.permissions)) {
        return ephemeral("Only a commissioner/moderator with Manage Threads can create a PvP thread.");
      }

      return NextResponse.json({
        type: 9,
        data: {
          custom_id: "create_pvp_thread_modal",
          title: "Create PvP Game Thread",
          components: [
            {
              type: 1,
              components: [
                {
                  type: 4,
                  custom_id: "thread_name",
                  label: "Game thread name",
                  style: 1,
                  required: true,
                  min_length: 1,
                  max_length: 100,
                  placeholder: "Colorado @ Houston (Week 11, 2027)",
                },
              ],
            },
          ],
        },
      });
    }

    if (customId.startsWith("ready:")) {
      const seasonId = customId.slice("ready:".length);
      if (!discordUserId) return ephemeral("Couldn't identify your Discord account.");

      const resolved = await resolvePlayer(admin, discordUserId, seasonId);
      if ("error" in resolved) return respondToResolveError(resolved);

      return markPlayerReady(admin, resolved.seasonId, resolved.seasonData, resolved.player, resolved.version);
    }

    if (customId.startsWith("extend:")) {
      const seasonId = customId.slice("extend:".length);
      if (!discordUserId) return ephemeral("Couldn't identify your Discord account.");

      // Validate before showing the form, so a not-yet-linked person gets a
      // clear error instead of an empty modal that can't actually submit.
      const resolved = await resolvePlayer(admin, discordUserId, seasonId);
      if ("error" in resolved) return respondToResolveError(resolved);

      return NextResponse.json({
        type: 9, // MODAL
        data: {
          custom_id: `extend_modal:${seasonId}`,
          title: "Request an Extension",
          components: [
            {
              type: 1,
              components: [
                {
                  type: 4, // TEXT_INPUT
                  custom_id: "date",
                  label: "Date needed until (MM/DD/YYYY)",
                  style: 1, // SHORT
                  required: true,
                  placeholder: "7/28/2026",
                },
              ],
            },
            {
              type: 1,
              components: [
                {
                  type: 4,
                  custom_id: "reason",
                  label: "Reason (optional)",
                  style: 2, // PARAGRAPH
                  required: false,
                  placeholder: "Traveling this week...",
                },
              ],
            },
          ],
        },
      });
    }
  }

  // Modal submit: the "Request an Extension" form
  if (interaction.type === 5 && typeof interaction.data?.custom_id === "string") {
    const customId = interaction.data.custom_id;

    if (customId.startsWith("genesis_pick_wager:")) {
      if (!discordUserId) {
        return ephemeral("Couldn't identify your Discord account.");
      }

      const parts = customId.split(":");
      const seasonId = parts[1];
      const matchupId = parts[2];
      const rawSide = parts[3];
      if (
        !seasonId ||
        !matchupId ||
        (rawSide !== "away" && rawSide !== "home")
      ) {
        return ephemeral("That Genesis wager form is invalid.");
      }

      let wagerText = "";
      let quote: string[] = [];
      for (const row of interaction.data.components ?? []) {
        for (const field of row.components ?? []) {
          if (field.custom_id?.split("|")[0] === "wager_amount" && typeof field.value === "string") {
            quote = field.custom_id.split("|");
            wagerText = field.value.trim().replace(/^\$/, "");
          }
        }
      }

      const wager = Number(wagerText);
      if (!Number.isInteger(wager) || wager <= 0) {
        return ephemeral("Enter a whole-dollar wager of at least $1.");
      }

      const { data: seasonRow, error: seasonError } = await admin
        .from("seasons")
        .select("season_data, updated_at")
        .eq("id", seasonId)
        .maybeSingle();
      if (seasonError || !seasonRow) {
        return ephemeral("Couldn't find that Genesis season.");
      }

      const seasonData = seasonRow.season_data as SeasonData;
      const matchup = seasonData.genesisPicks?.matchups.find(
        (item) => item.id === matchupId
      );
      if (!matchup) {
        return ephemeral("That Genesis matchup could not be found.");
      }

      const [awayTeamRoleId, homeTeamRoleId] = await Promise.all([
        resolveGenesisRoleIdForTeam(
          matchup.awayTeam,
          interaction.guild_id,
          seasonData.discordTeamRoleIds
        ),
        resolveGenesisRoleIdForTeam(
          matchup.homeTeam,
          interaction.guild_id,
          seasonData.discordTeamRoleIds
        ),
      ]);
      const memberRoles = new Set(interaction.member?.roles || []);
      if (
        Boolean(awayTeamRoleId && memberRoles.has(awayTeamRoleId)) ||
        Boolean(homeTeamRoleId && memberRoles.has(homeTeamRoleId))
      ) {
        return ephemeral(
          `🚫 You can't wager on **${matchup.awayTeam} vs. ${matchup.homeTeam}** because your team is playing in this matchup.`
        );
      }

      const shared = seasonId === genesisRoom && memberRelease();
      if (!shared && matchup.picks[discordUserId]) {
        return ephemeral("🔒 Your pick and wager for this matchup are already locked.");
      }

      const wagerTeam = await resolveGenesisWagerTeam({
        admin,
        seasonId,
        seasonData,
        discordUserId,
        memberRoleIds: interaction.member?.roles || [],
      });

      if (shared) {
        if (interaction.channel_id !== matchup.threadId || quote.length !== 3) {
          return ephemeral("Open the matchup thread and choose a side again.");
        }
        const saved = await commitWager(admin, { season_data: seasonData, updated_at: seasonRow.updated_at }, {
          discordUserId, discordUsername: discordDisplayName, team: wagerTeam,
        }, {
          matchupId, side: rawSide, wager, awayLine: Number(quote[1]), revision: quote[2] || null,
        });
        if (saved.error) return ephemeral(saved.error);
        after(async () => {
          if (!(await syncWager(admin, matchupId))) await retryWager(admin, matchupId);
        });
        const team = rawSide === "away" ? matchup.awayTeam : matchup.homeTeam;
        const line = rawSide === "away" ? matchup.awayLine : -matchup.awayLine;
        const remaining = genesisAvailableBankroll(saved.data, discordUserId);
        return ephemeral(
          `✅ Pick locked · **${team} ${line === 0 ? "PK" : (line > 0 ? "+" : "") + line}** for **$${wager}**. Available **$${remaining}**. Your pick and wager are public and final.`
        );
      }

      // The season state is one JSON document. Use optimistic concurrency so
      // two people wagering at nearly the same moment cannot overwrite each
      // other's picks or spend the same user's bankroll twice.
      let candidateSeasonData = seasonData;
      let candidateUpdatedAt = seasonRow.updated_at as string;
      let nextSeasonData: SeasonData | null = null;

      for (let attempt = 0; attempt < 5; attempt++) {
        const saved = saveGenesisPick(candidateSeasonData, matchupId, {
          discordUserId,
          discordUsername: discordDisplayName,
          side: rawSide,
          team: wagerTeam,
          wager,
          pickedAt: new Date().toISOString(),
        });
        if (!saved.ok) return ephemeral(saved.error);

        const nextUpdatedAt = new Date(Date.now() + attempt).toISOString();
        const { data: updatedRow, error: updateError } = await admin
          .from("seasons")
          .update({
            season_data: saved.seasonData,
            updated_at: nextUpdatedAt,
          })
          .eq("id", seasonId)
          .eq("updated_at", candidateUpdatedAt)
          .select("season_data")
          .maybeSingle();

        if (updateError) {
          return ephemeral("Couldn't save your Genesis pick and wager. Try again.");
        }
        if (updatedRow) {
          nextSeasonData = saved.seasonData;
          break;
        }

        const { data: freshRow, error: freshError } = await admin
          .from("seasons")
          .select("season_data, updated_at")
          .eq("id", seasonId)
          .maybeSingle();
        if (freshError || !freshRow) {
          return ephemeral("Couldn't refresh the Genesis matchup. Try again.");
        }
        candidateSeasonData = freshRow.season_data as SeasonData;
        candidateUpdatedAt = freshRow.updated_at as string;
      }

      if (!nextSeasonData) {
        return ephemeral(
          "Several picks arrived at the same time. Please submit your wager once more."
        );
      }

      const savedMatchup = nextSeasonData.genesisPicks?.matchups.find(
        (item) => item.id === matchupId
      );
      let summaryWarning: string | undefined;
      if (savedMatchup) {
        const summary = await syncGenesisPickSummary(savedMatchup);
        summaryWarning = summary.warning;
        if (
          !summary.warning &&
          summary.matchup.pickSummaryMessageId !==
            savedMatchup.pickSummaryMessageId
        ) {
          // This only runs when Discord had to recreate a deleted summary.
          // Merge the new message ID into the latest state with the same
          // collision protection used above, preserving any picks that landed
          // while the Discord request was in flight.
          for (let attempt = 0; attempt < 3; attempt++) {
            const { data: latestRow } = await admin
              .from("seasons")
              .select("season_data, updated_at")
              .eq("id", seasonId)
              .maybeSingle();
            if (!latestRow) break;

            const latestSeasonData = latestRow.season_data as SeasonData;
            const latestState = latestSeasonData.genesisPicks;
            if (!latestState) break;

            const mergedSeasonData: SeasonData = {
              ...latestSeasonData,
              genesisPicks: {
                ...latestState,
                matchups: latestState.matchups.map((item) =>
                  item.id === matchupId
                    ? {
                        ...item,
                        pickSummaryMessageId:
                          summary.matchup.pickSummaryMessageId,
                      }
                    : item
                ),
              },
            };
            const mergedUpdatedAt = new Date(
              Date.now() + attempt
            ).toISOString();
            const { data: mergedRow } = await admin
              .from("seasons")
              .update({
                season_data: mergedSeasonData,
                updated_at: mergedUpdatedAt,
              })
              .eq("id", seasonId)
              .eq("updated_at", latestRow.updated_at as string)
              .select("season_data")
              .maybeSingle();
            if (mergedRow) {
              nextSeasonData = mergedSeasonData;
              break;
            }
          }
        }
      }

      const team = rawSide === "away" ? matchup.awayTeam : matchup.homeTeam;
      const signedLine =
        rawSide === "away" ? matchup.awayLine : -matchup.awayLine;
      const lineText =
        signedLine === 0
          ? "PK"
          : `${signedLine > 0 ? "+" : ""}${signedLine.toFixed(1)}`;
      const remaining = genesisAvailableBankroll(nextSeasonData, discordUserId);

      return ephemeral(
        `🔒 Pick locked: **${team} ${lineText}** for **$${wager}**. Available bankroll: **$${remaining}**. Your side and wager are now visible in the public thread summary and cannot be changed.${
          summaryWarning ? ` Warning: ${summaryWarning}` : ""
        }`
      );
    }

    if (customId.startsWith("genesis_final_score_modal:")) {
      if (!discordUserId) {
        return ephemeral("Couldn't identify your Discord account.");
      }

      const parts = customId.split(":");
      const seasonId = parts[1];
      const matchupId = parts[2];
      if (!seasonId || !matchupId) {
        return ephemeral("That Genesis final-score form is invalid.");
      }

      const values = new Map<string, string>();
      for (const row of interaction.data.components ?? []) {
        for (const field of row.components ?? []) {
          if (field.custom_id && typeof field.value === "string") {
            values.set(field.custom_id, field.value);
          }
        }
      }

      const awayScore = Number(values.get("away_score"));
      const homeScore = Number(values.get("home_score"));

      if (
        !Number.isInteger(awayScore) ||
        !Number.isInteger(homeScore) ||
        awayScore < 0 ||
        homeScore < 0
      ) {
        return ephemeral("Final scores must be whole numbers of 0 or greater.");
      }

      if (awayScore === homeScore) {
        return ephemeral("College football games cannot end in a tie.");
      }

      const resolved = await resolveGenesisMatchupById(
        admin,
        seasonId,
        matchupId
      );
      if ("error" in resolved) return respondToResolveError(resolved);

      const matchup = resolved.matchup;
      const roleAuth = await authorizeGenesisScheduleOrFinal(
        admin,
        matchup,
        interaction.guild_id,
        interaction.member?.roles,
        resolved.seasonData.discordTeamRoleIds,
        resolved.commissionerUserId,
        discordUserId
      );
      if (!roleAuth.ok) return ephemeral(roleAuth.error);

      const isCorrection = matchup.status === "settled";
      if (isCorrection && matchup.finalAwayScore === awayScore && matchup.finalHomeScore === homeScore) {
        return ephemeral(`✅ Already saved: **${matchup.awayTeam} ${awayScore} – ${matchup.homeTeam} ${homeScore}**.`);
      }
      const settled = settleGenesisMatchupByScore(
        resolved.seasonData,
        matchupId,
        awayScore,
        homeScore
      );

      if ("error" in settled) {
        return ephemeral(settled.error);
      }

      // Commit first. Never announce an uncommitted score or overwrite a
      // concurrent check-in with the snapshot from before Discord updates.
      const saved = await saveSeason(admin, seasonId, settled.seasonData, undefined, resolved.version);
      if (saved.error) {
        return ephemeral("Couldn't confirm the final score. Check the game in Genesis before trying again.");
      }

      const score = `**${matchup.awayTeam} ${awayScore} – ${matchup.homeTeam} ${homeScore}**`;
      const confirmation = isCorrection
        ? `✏️ Final corrected: ${score}. Genesis picks were re-graded.`
        : `🏁 Final saved: ${score}. Genesis picks have been graded.`;
      after(async () => {
        const synced = await syncSavedFinal(admin, seasonId, {
          matchup: settled.matchup,
          seasonData: settled.seasonData,
          awayScore, homeScore,
          atsWinner: settled.atsWinner,
          corrected: isCorrection,
        }).catch(() => false);
        if (!synced) console.warn("Genesis final saved but Discord updates incomplete");
      });
      return ephemeral(confirmation);
    }

    if (customId.startsWith("genesis_stream_modal:")) {
      if (!discordUserId) {
        return ephemeral("Couldn't identify your Discord account.");
      }

      const parts = customId.split(":");
      const seasonId = parts[1];
      const matchupId = parts[2];
      if (!seasonId || !matchupId) {
        return ephemeral("That Genesis stream form is invalid.");
      }

      const values = new Map<string, string>();
      for (const row of interaction.data.components ?? []) {
        for (const field of row.components ?? []) {
          if (field.custom_id && typeof field.value === "string") {
            values.set(field.custom_id, field.value);
          }
        }
      }

      const streamUrl = validGenesisStreamUrl(values.get("stream_url") ?? "");
      if (!streamUrl) {
        return ephemeral("Use a valid YouTube or Twitch stream link.");
      }

      const resolved = await resolveGenesisMatchupById(
        admin,
        seasonId,
        matchupId
      );
      if ("error" in resolved) return respondToResolveError(resolved);

      const picksState = resolved.seasonData.genesisPicks;
      const matchup = resolved.matchup;
      if (!picksState) {
        return ephemeral("That Genesis matchup could not be found.");
      }

      const roleAuth = await authorizeGenesisScheduleOrFinal(
        admin,
        matchup,
        interaction.guild_id,
        interaction.member?.roles,
        resolved.seasonData.discordTeamRoleIds,
        resolved.commissionerUserId,
        discordUserId
      );
      if (!roleAuth.ok) return ephemeral(roleAuth.error);

      if (matchup.status === "locked") {
        return ephemeral("🔒 Genesis picks are already closed for this game.");
      }
      if (matchup.status === "settled") {
        return ephemeral("This Genesis matchup is already final.");
      }
      if (matchup.status === "voided") {
        return ephemeral("🚫 This Genesis matchup was voided for an Auto Sim or Force Win.");
      }

      const lockedAt = new Date().toISOString();
      const nextMatchups = picksState.matchups.map((item) =>
        item.id === matchupId
          ? {
              ...item,
              teamRoleIds: roleAuth.teamRoleIds,
              watch: { since: Date.parse(lockedAt), ...item.watch, stream: { url: streamUrl, at: Date.parse(lockedAt) } },
              status: "locked" as const,
              lockedAt,
            }
          : item
      );

      let nextSeasonData: SeasonData = {
        ...resolved.seasonData,
        genesisPicks: {
          ...picksState,
          matchups: nextMatchups,
        },
      };

      const lockedSummaryMatchup = nextMatchups.find(
        (item) => item.id === matchupId
      )!;
      const pickSummary = await syncGenesisPickSummary(lockedSummaryMatchup);
      if (
        pickSummary.matchup.pickSummaryMessageId !==
        lockedSummaryMatchup.pickSummaryMessageId
      ) {
        nextSeasonData = {
          ...nextSeasonData,
          genesisPicks: {
            ...nextSeasonData.genesisPicks!,
            matchups: nextMatchups.map((item) =>
              item.id === matchupId ? pickSummary.matchup : item
            ),
          },
        };
      }

      const lockedButtonMatchup = nextSeasonData.genesisPicks?.matchups.find(
        (item) => item.id === matchupId
      );
      if (lockedButtonMatchup) {
        await syncGenesisStarterButtons(seasonId, lockedButtonMatchup);
      }

      const leaderboard = await syncGenesisLeaderboard(nextSeasonData);
      const syncedSeasonData = leaderboard.seasonData;

      const { error: updateError } = await saveSeason(admin, seasonId, syncedSeasonData);

      if (updateError) {
        return ephemeral("Couldn't lock Genesis picks. Try again.");
      }

      const pickCount = Object.keys(matchup.picks || {}).length;
      const announcement = await postGenesisStreamStartAnnouncement({
        threadId: matchup.threadId,
        discordUserId,
        streamUrl,
        pin: pinStream,
        pickCount,
      });

      return ephemeral(
        `${announcement} 🔒 Genesis picks are now closed with ${pickCount} pick${pickCount === 1 ? "" : "s"} locked in.${
          leaderboard.warning
            ? ` Leaderboard warning: ${leaderboard.warning}`
            : " #genesis-picks updated."
        }`
      );
    }

    if (customId === "create_pvp_thread_modal") {
      if (!interaction.guild_id) {
        return ephemeral("PvP threads can only be created inside the server.");
      }
      if (!hasThreadManagementPermission(interaction.member?.permissions)) {
        return ephemeral("Only a commissioner/moderator with Manage Threads can create a PvP thread.");
      }

      const values = new Map<string, string>();
      for (const row of interaction.data.components ?? []) {
        for (const field of row.components ?? []) {
          if (field.custom_id && typeof field.value === "string") {
            values.set(field.custom_id, field.value);
          }
        }
      }

      const threadName = (values.get("thread_name") ?? "").trim();
      if (!threadName) return ephemeral("Give the PvP thread a name.");

      try {
        const result = await createGenesisPvpThread(threadName);
        return ephemeral(
          "✅ Created <#" +
            result.thread.id +
            "> under <#" +
            PVP_PARENT_CHANNEL_ID +
            ">. Tagged @genesis without individually adding every member."
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown Discord error.";
        return ephemeral("Couldn't create the PvP thread: " + message);
      }
    }

    if (customId.startsWith("extend_modal:")) {
      const seasonId = customId.slice("extend_modal:".length);
      if (!discordUserId) return ephemeral("Couldn't identify your Discord account.");

      const values = new Map<string, string>();
      for (const row of interaction.data.components ?? []) {
        for (const field of row.components ?? []) {
          if (field.custom_id && typeof field.value === "string") {
            values.set(field.custom_id, field.value);
          }
        }
      }

      const rawDate = values.get("date") ?? "";
      const requestedUntilDate = parseModalDate(rawDate);

      if (!requestedUntilDate) {
        return ephemeral(
          `Couldn't understand "${rawDate}" as a date. Click the button again and use MM/DD/YYYY (e.g. 7/28/2026).`
        );
      }

      const resolved = await resolvePlayer(admin, discordUserId, seasonId);
      if ("error" in resolved) return respondToResolveError(resolved);

      const { seasonData, player } = resolved;
      const week = seasonData.currentWeek;

      const existing = seasonData.extensionRequests.find(
        (request) =>
          request.playerId === player.id &&
          request.week === week &&
          (request.status === "pending" || request.status === "granted")
      );

      if (existing) {
        return ephemeral(
          existing.status === "granted"
            ? "You already have a granted extension for this week."
            : "You already have a pending extension request for this week."
        );
      }

      const reason = (values.get("reason") ?? "").trim() || undefined;

      const request: ExtensionRequest = {
        id: crypto.randomUUID(),
        playerId: player.id,
        week,
        requestedUntilDate,
        reason,
        status: "pending",
        requestedAt: new Date().toISOString(),
      };

      const nextSeasonData: SeasonData = {
        ...seasonData,
        extensionRequests: [...seasonData.extensionRequests, request],
      };

      const { error: updateError } = await saveSeason(admin, seasonId, nextSeasonData);

      if (updateError) {
        return ephemeral("Something went wrong saving your extension request. Try again.");
      }

      // The modal reply above is ephemeral (only the requester sees it) --
      // this is the public @everyone alert, same as the website's "Request
      // Extension" button posts.
      const publicMessage = buildDiscordMessage({
        type: "extension_requested",
        seasonTitle: seasonData.seasonTitle,
        week,
        playerName: player.name,
        team: player.team,
        requestedUntilDate,
        reason,
      });
      if (publicMessage) {
        await sendDiscordMessage(publicMessage);
      }

      return ephemeral(
        `🕒 Extension requested until ${requestedUntilDate} for ${periodHeading(seasonData.periodLabel, week, seasonData.seasonYear)}. The commissioner will review it.`
      );
    }
  }

  return NextResponse.json({ error: "Unhandled interaction" }, { status: 400 });
}
