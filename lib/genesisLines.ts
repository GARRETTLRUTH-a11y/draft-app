import {previousCoach} from "./coachAt";
import {weekNumber} from "./dynasty";
import { coachForm, lineEvidence, type LineSnapshot } from "./lineForm";
import type {
  GenesisHistoricalGame,
  GenesisHistory,
  GenesisPostseasonAchievement,
  SeasonData,
  SeasonPlayer,
} from "@/lib/season";

export const WEEKLY_RANKINGS_CHANNEL_ID = "1412974513720918188";
export const SEASON_SUMMARY_CHANNEL_ID = "1455943133295542397";

const DISCORD_API_BASE = "https://discord.com/api/v10";
const OPENAI_API_BASE = "https://api.openai.com/v1";
const DEFAULT_OPENAI_MODEL = "gpt-6-luna";

type DiscordMessage = {
  id: string;
  channel_id: string;
  timestamp?: string;
  content?: string;
  embeds?: {
    title?: string;
    description?: string;
    fields?: { name?: string; value?: string }[];
  }[];
};

type ParsedGame = {
  sourceMessageId: string;
  seasonYear: number | null;
  stage: string | null;
  teamA: string;
  scoreA: number;
  teamB: string;
  scoreB: number;
  gameType: "pvp" | "cpu" | "unknown";
  playerA: string | null;
  playerB: string | null;
};

type ParsedPostseasonAchievement = {
  sourceMessageId: string;
  seasonYear: number | null;
  team: string | null;
  player: string | null;
  type:
    | "conference_championship_appearance"
    | "conference_championship"
    | "playoff_appearance"
    | "semifinal_appearance"
    | "championship_appearance"
    | "championship";
  label: string | null;
};

type ParsedHistoryChunk = {
  games: ParsedGame[];
  postseasonAchievements: ParsedPostseasonAchievement[];
};

export type GenesisLineResult = {
  awayTeam: string;
  homeTeam: string;
  neutral: boolean;
  stage?: string;
  seasonYear?: number;
  favorite: string | null;
  spread: number;
  displayLine: string;
  projectedAwayScore: number;
  projectedHomeScore: number;
  confidence: "Low" | "Medium" | "High";
  confidenceScore: number;
  historyGamesUsed: number;
  ratingMargin: number;
  historyAdjustment: number;
  homeFieldAdjustment: number;
  calculation: {
    awayRatings: { overall: number; offense: number; defense: number };
    homeRatings: { overall: number; offense: number; defense: number };
    overallRatingsComponent: number;
    offenseDefenseMatchupComponent: number;
    teamFormComponent: number;
    coachPvpFormComponent: number;
    directPvpComponent: number;
    postseasonComponent: number;
    cpuLossComponent: number;
    historyBeforeCap: number;
    historyAfterCap: number;
    homeFieldComponent: number;
    finalAwayMargin: number;
  };
  notes: string[];
};

export function withGenesisAwayLine(
  line: GenesisLineResult,
  awayLine: number
): GenesisLineResult {
  const normalizedAwayLine = Math.abs(awayLine) < 0.001 ? 0 : awayLine;
  const favorite =
    normalizedAwayLine < 0
      ? line.awayTeam
      : normalizedAwayLine > 0
        ? line.homeTeam
        : null;
  const spread = Math.abs(normalizedAwayLine);
  const displayLine = favorite
    ? `${favorite} -${spread.toFixed(1)}`
    : "Pick'em";

  return {
    ...line,
    favorite,
    spread,
    displayLine,
    notes: [
      ...line.notes,
      `Commissioner confirmed an adjusted Genesis line of ${displayLine}.`,
    ],
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function roundHalf(value: number) {
  return Math.sign(value) * Math.round(Math.abs(value) * 2) / 2 || 0;
}

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function sameHistoricalTeamPair(
  game: GenesisHistoricalGame,
  awayTeam: string,
  homeTeam: string
) {
  const gameTeams = new Set([normalize(game.teamA), normalize(game.teamB)]);
  return (
    gameTeams.has(normalize(awayTeam)) &&
    gameTeams.has(normalize(homeTeam)) &&
    gameTeams.size === 2
  );
}

function genesisModelGames(seasonData: SeasonData) {
  const allGames = seasonData.genesisHistory?.games || [];
  const voidedMatchups =
    seasonData.genesisPicks?.matchups.filter(
      (matchup) => matchup.status === "voided"
    ) || [];

  if (!voidedMatchups.length || !allGames.length) {
    return { games: allGames, excludedVoidResults: 0 };
  }

  const excludedIds = new Set<string>();

  for (const matchup of voidedMatchups) {
    const createdMs = new Date(matchup.createdAt).getTime();

    const matchingGame = allGames
      .filter((game) => {
        if (!sameHistoricalTeamPair(game, matchup.awayTeam, matchup.homeTeam)) {
          return false;
        }

        if (
          typeof game.seasonYear === "number" &&
          game.seasonYear !== matchup.seasonYear
        ) {
          return false;
        }

        if (
          game.stage?.trim() &&
          matchup.stage?.trim() &&
          normalize(game.stage) !== normalize(matchup.stage)
        ) {
          return false;
        }

        if (!game.sourceTimestamp) return false;
        const sourceMs = new Date(game.sourceTimestamp).getTime();
        if (!Number.isFinite(sourceMs) || !Number.isFinite(createdMs)) return false;

        return sourceMs >= createdMs - 5 * 60 * 1000;
      })
      .sort((a, b) =>
        (a.sourceTimestamp || "").localeCompare(b.sourceTimestamp || "")
      )[0];

    if (matchingGame) excludedIds.add(matchingGame.id);
  }

  return {
    games: allGames.filter((game) => !excludedIds.has(game.id)),
    excludedVoidResults: excludedIds.size,
  };
}


function messageText(message: DiscordMessage) {
  const embedText = (message.embeds || [])
    .flatMap((embed) => [
      embed.title || "",
      embed.description || "",
      ...(embed.fields || []).flatMap((field) => [field.name || "", field.value || ""]),
    ])
    .filter(Boolean)
    .join("\n");

  return [message.content || "", embedText].filter(Boolean).join("\n").trim();
}

async function discordApi(path: string) {
  const botToken = process.env.DISCORD_BOT_TOKEN;
  if (!botToken) throw new Error("DISCORD_BOT_TOKEN is not configured.");

  return fetch(`${DISCORD_API_BASE}${path}`, {
    headers: { Authorization: `Bot ${botToken}` },
    cache: "no-store",
  });
}

async function fetchMessagesFromChannel(channelId: string, maxMessages: number) {
  const messages: DiscordMessage[] = [];
  let before: string | undefined;

  while (messages.length < maxMessages) {
    const params = new URLSearchParams({
      limit: String(Math.min(100, maxMessages - messages.length)),
    });
    if (before) params.set("before", before);

    const response = await discordApi(
      `/channels/${channelId}/messages?${params.toString()}`
    );

    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `Could not read Discord history from channel ${channelId}: ${body || response.statusText}`
      );
    }

    const page = (await response.json()) as DiscordMessage[];
    if (!page.length) break;

    messages.push(...page);
    before = page[page.length - 1]?.id;

    if (page.length < 100) break;
  }

  return messages.slice(0, maxMessages);
}

function compareSnowflakes(a: string, b: string) {
  try {
    const left = BigInt(a);
    const right = BigInt(b);
    return left < right ? -1 : left > right ? 1 : 0;
  } catch {
    return a.localeCompare(b);
  }
}

function latestMessageId(messages: DiscordMessage[]) {
  return messages.reduce<string | undefined>((latest, message) => {
    if (!latest || compareSnowflakes(message.id, latest) > 0) return message.id;
    return latest;
  }, undefined);
}

async function fetchMessagesAfter(
  channelId: string,
  afterId: string,
  maxMessages: number
) {
  const messages: DiscordMessage[] = [];
  let after = afterId;

  while (messages.length < maxMessages) {
    const params = new URLSearchParams({
      limit: String(Math.min(100, maxMessages - messages.length)),
      after,
    });

    const response = await discordApi(
      `/channels/${channelId}/messages?${params.toString()}`
    );

    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `Could not read new Discord history from channel ${channelId}: ${body || response.statusText}`
      );
    }

    const page = (await response.json()) as DiscordMessage[];
    if (!page.length) break;

    const ordered = [...page].sort((a, b) => compareSnowflakes(a.id, b.id));
    messages.push(...ordered);

    const nextAfter = latestMessageId(page);
    if (!nextAfter || nextAfter === after) break;
    after = nextAfter;

    if (page.length < 100) break;
  }

  return messages.slice(0, maxMessages);
}

async function resolveSourceMessageChannels(sourceChannelId: string) {
  const response = await discordApi(`/channels/${sourceChannelId}`);
  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `Could not inspect Discord source ${sourceChannelId}: ${body || response.statusText}`
    );
  }

  const channel = (await response.json()) as {
    id: string;
    type?: number;
    guild_id?: string;
    name?: string;
  };

  // Forum and Media parents hold posts as child threads rather than messages.
  if ((channel.type === 15 || channel.type === 16) && channel.guild_id) {
    const threadIds = new Set<string>();

    const activeResponse = await discordApi(
      `/guilds/${channel.guild_id}/threads/active`
    );
    if (activeResponse.ok) {
      const active = (await activeResponse.json()) as {
        threads?: { id: string; parent_id?: string }[];
      };
      for (const thread of active.threads || []) {
        if (thread.parent_id === sourceChannelId) threadIds.add(thread.id);
      }
    }

    let before: string | undefined;
    for (let pageIndex = 0; pageIndex < 5; pageIndex++) {
      const params = new URLSearchParams({ limit: "100" });
      if (before) params.set("before", before);

      const archivedResponse = await discordApi(
        `/channels/${sourceChannelId}/threads/archived/public?${params.toString()}`
      );

      if (!archivedResponse.ok) break;

      const archived = (await archivedResponse.json()) as {
        threads?: {
          id: string;
          parent_id?: string;
          thread_metadata?: { archive_timestamp?: string };
        }[];
        has_more?: boolean;
      };

      const threads = archived.threads || [];
      for (const thread of threads) {
        if (thread.parent_id === sourceChannelId) threadIds.add(thread.id);
      }

      if (!archived.has_more || !threads.length) break;
      before =
        threads[threads.length - 1]?.thread_metadata?.archive_timestamp || undefined;
      if (!before) break;
    }

    return [...threadIds];
  }

  return [sourceChannelId];
}

export type GenesisSyncMode = "full" | "incremental";

async function fetchSourceMessages(
  sourceChannelId: string,
  maxMessagesPerSource: number,
  existingCursors: Record<string, string>,
  mode: GenesisSyncMode
) {
  const messageChannels = await resolveSourceMessageChannels(sourceChannelId);
  const all: DiscordMessage[] = [];
  const cursors: Record<string, string> = {};

  // A full rebuild spreads its message budget across forum threads so one
  // busy thread cannot consume the entire backfill. Incremental sync instead
  // spends the budget only on channels that actually have new messages.
  const fullPerChannelLimit =
    messageChannels.length > 1
      ? Math.max(10, Math.ceil(maxMessagesPerSource / messageChannels.length))
      : maxMessagesPerSource;

  for (const channelId of messageChannels) {
    if (mode === "incremental" && all.length >= maxMessagesPerSource) break;

    const existingCursor = existingCursors[channelId];
    const remaining = Math.max(1, maxMessagesPerSource - all.length);
    const limit =
      mode === "full"
        ? fullPerChannelLimit
        : existingCursor
          ? remaining
          : Math.min(50, remaining);

    const messages =
      mode === "incremental" && existingCursor
        ? await fetchMessagesAfter(channelId, existingCursor, limit)
        : await fetchMessagesFromChannel(channelId, limit);

    all.push(...messages);

    const latest = latestMessageId(messages);
    if (latest) {
      cursors[channelId] = latest;
    } else if (existingCursor) {
      cursors[channelId] = existingCursor;
    }
  }

  const deduped = new Map<string, DiscordMessage>();
  for (const message of all) deduped.set(message.id, message);

  return {
    messages: [...deduped.values()]
      .filter((message) => messageText(message).length > 0)
      .sort((a, b) => (a.timestamp || "").localeCompare(b.timestamp || "")),
    cursors,
  };
}

function outputTextFromResponse(payload: unknown) {
  const response = payload as {
    output_text?: string;
    output?: {
      content?: { type?: string; text?: string }[];
    }[];
  };

  if (response.output_text) return response.output_text;

  for (const item of response.output || []) {
    for (const content of item.content || []) {
      if (content.type === "output_text" && content.text) return content.text;
    }
  }

  return "";
}

function buildRosterHint(seasonData: SeasonData) {
  return seasonData.players
    .filter((player) => player.team)
    .map((player) => `${player.team} = ${player.name}`)
    .join("; ");
}

async function parseMessageChunk(
  messages: DiscordMessage[],
  sourceChannelId: string,
  seasonData: SeasonData
): Promise<ParsedHistoryChunk> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured.");

  const items = messages.map((message) => ({
    sourceMessageId: message.id,
    timestamp: message.timestamp || null,
    text: messageText(message),
  }));

  const instructions = [
    "You extract completed EA Sports College Football dynasty results and postseason accomplishments from Discord history.",
    "For games, return ONLY actual completed games with both teams and both final scores.",
    "Do not treat rankings, records, polls, betting lines, projected scores, schedules, or future matchups as completed games.",
    "One Discord message may contain many completed games.",
    "Preserve the exact sourceMessageId supplied with each extracted game.",
    "Use seasonYear and stage only when they are stated or can be unambiguously inferred from the local message context; otherwise return null.",
    "gameType is pvp only when both sides are human-controlled league teams/users, cpu when exactly one side is human-controlled and the opponent is CPU, otherwise unknown.",
    "Do not invent player names. Use playerA/playerB only when the message identifies them or when the result clearly belongs to the current-season roster mapping and current season year.",
    "Also extract explicit postseason accomplishments when stated: conference championship appearance, conference championship win, playoff appearance, semifinal appearance, national championship appearance, and national championship.",
    "Do not infer a postseason accomplishment merely from rankings or a strong record. It must be explicit in the Discord text or unambiguous from a postseason result.",
    "For a conference champion, emit conference_championship. Do not also emit conference_championship_appearance for the same player/team/season.",
    "For a conference title-game loser, emit conference_championship_appearance.",
    "For a national champion, emit type championship. Do not also emit championship_appearance for the same player/team/season unless the source separately states it.",
    "For a national championship-game loser, emit championship_appearance. For a semifinal participant that did not reach the title game, emit semifinal_appearance. For other playoff qualifiers, emit playoff_appearance.",
    `Current dynasty season year: ${seasonData.seasonYear}.`,
    `Current human team mapping: ${buildRosterHint(seasonData) || "none supplied"}.`,
  ].join(" ");

  const response = await fetch(`${OPENAI_API_BASE}/responses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_GENESIS_MODEL || DEFAULT_OPENAI_MODEL,
      instructions,
      input: JSON.stringify({
        sourceChannelId,
        messages: items,
      }),
      text: {
        format: {
          type: "json_schema",
          name: "genesis_history",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              games: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    sourceMessageId: { type: "string" },
                    seasonYear: { type: ["integer", "null"] },
                    stage: { type: ["string", "null"] },
                    teamA: { type: "string" },
                    scoreA: { type: "integer" },
                    teamB: { type: "string" },
                    scoreB: { type: "integer" },
                    gameType: {
                      type: "string",
                      enum: ["pvp", "cpu", "unknown"],
                    },
                    playerA: { type: ["string", "null"] },
                    playerB: { type: ["string", "null"] },
                  },
                  required: [
                    "sourceMessageId",
                    "seasonYear",
                    "stage",
                    "teamA",
                    "scoreA",
                    "teamB",
                    "scoreB",
                    "gameType",
                    "playerA",
                    "playerB",
                  ],
                },
              },
              postseasonAchievements: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    sourceMessageId: { type: "string" },
                    seasonYear: { type: ["integer", "null"] },
                    team: { type: ["string", "null"] },
                    player: { type: ["string", "null"] },
                    type: {
                      type: "string",
                      enum: [
                        "conference_championship_appearance",
                        "conference_championship",
                        "playoff_appearance",
                        "semifinal_appearance",
                        "championship_appearance",
                        "championship"
                      ],
                    },
                    label: { type: ["string", "null"] },
                  },
                  required: [
                    "sourceMessageId",
                    "seasonYear",
                    "team",
                    "player",
                    "type",
                    "label"
                  ],
                },
              },
            },
            required: ["games", "postseasonAchievements"],
          },
        },
      },
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `OpenAI could not parse Genesis history: ${body || response.statusText}`
    );
  }

  const payload = await response.json();
  const outputText = outputTextFromResponse(payload);
  if (!outputText) throw new Error("OpenAI returned no parsed history output.");

  const parsed = JSON.parse(outputText) as Partial<ParsedHistoryChunk>;
  return {
    games: parsed.games || [],
    postseasonAchievements: parsed.postseasonAchievements || [],
  };
}

export function genesisGameFingerprint(game: {
  seasonYear?: number | null;
  stage?: string | null;
  teamA: string;
  scoreA: number;
  teamB: string;
  scoreB: number;
}) {
  const sides = [
    `${normalize(game.teamA)}:${game.scoreA}`,
    `${normalize(game.teamB)}:${game.scoreB}`,
  ].sort();

  return [
    game.seasonYear ?? "?",
    normalize(game.stage || "?"),
    sides[0],
    sides[1],
  ].join("|");
}

function settledMatchupSourceGameId(
  seasonData: SeasonData,
  game: GenesisHistoricalGame
) {
  const gameTimestamp = game.sourceTimestamp
    ? new Date(game.sourceTimestamp).getTime()
    : Number.NaN;

  const matchup = seasonData.genesisPicks?.matchups
    .filter((matchup) => {
      if (
        matchup.status !== "settled" ||
        typeof matchup.finalAwayScore !== "number" ||
        typeof matchup.finalHomeScore !== "number"
      ) {
        return false;
      }
      if (!sameHistoricalTeamPair(game, matchup.awayTeam, matchup.homeTeam)) {
        return false;
      }
      if (
        typeof game.seasonYear === "number" &&
        game.seasonYear !== matchup.seasonYear
      ) {
        return false;
      }

      const gameAwayScore =
        normalize(game.teamA) === normalize(matchup.awayTeam)
          ? game.scoreA
          : game.scoreB;
      const gameHomeScore =
        normalize(game.teamA) === normalize(matchup.homeTeam)
          ? game.scoreA
          : game.scoreB;

      if (
        gameAwayScore !== matchup.finalAwayScore ||
        gameHomeScore !== matchup.finalHomeScore
      ) {
        return false;
      }

      const createdMs = new Date(matchup.createdAt).getTime();
      return (
        !Number.isFinite(gameTimestamp) ||
        !Number.isFinite(createdMs) ||
        gameTimestamp >= createdMs - 5 * 60 * 1000
      );
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  if (!matchup) return undefined;
  return (
    matchup.sourceGameId ||
    genesisGameFingerprint({
      seasonYear: matchup.seasonYear,
      stage: matchup.stage,
      teamA: matchup.awayTeam,
      scoreA: matchup.finalAwayScore!,
      teamB: matchup.homeTeam,
      scoreB: matchup.finalHomeScore!,
    })
  );
}

function settledMatchupHistoryGame(
  seasonData: SeasonData,
  matchup: NonNullable<SeasonData["genesisPicks"]>["matchups"][number]
) {
  if (
    matchup.status !== "settled" ||
    typeof matchup.finalAwayScore !== "number" ||
    typeof matchup.finalHomeScore !== "number"
  ) {
    return null;
  }

  const coachFor=(team:string)=>{
    const w=matchup.seasonWeek!=null?matchup.seasonWeek-1:weekNumber(matchup.stage||"",matchup.seasonYear);
    const old=w===null?undefined:previousCoach(seasonData,team,matchup.seasonYear,w);
    return old===undefined?playerForTeam(seasonData.players,team)?.name:old??undefined;
  };
  const game: GenesisHistoricalGame = {
    id:
      matchup.sourceGameId ||
      genesisGameFingerprint({
        seasonYear: matchup.seasonYear,
        stage: matchup.stage,
        teamA: matchup.awayTeam,
        scoreA: matchup.finalAwayScore,
        teamB: matchup.homeTeam,
        scoreB: matchup.finalHomeScore,
      }),
    sourceChannelId: matchup.threadId,
    sourceMessageId: `entered-final:${matchup.id}`,
    sourceTimestamp: matchup.settledAt || matchup.createdAt,
    seasonYear: matchup.seasonYear,
    stage: matchup.stage?.trim() || undefined,
    teamA: matchup.awayTeam,
    scoreA: matchup.finalAwayScore,
    teamB: matchup.homeTeam,
    scoreB: matchup.finalHomeScore,
    gameType: "pvp",
    playerA: coachFor(matchup.awayTeam),
    playerB: coachFor(matchup.homeTeam),
  };

  return game;
}

function mergeGame(
  existing: GenesisHistoricalGame | undefined,
  incoming: GenesisHistoricalGame
) {
  if (!existing) return incoming;

  return {
    ...existing,
    ...incoming,
    gameType:
      incoming.gameType !== "unknown" ? incoming.gameType : existing.gameType,
    playerA: incoming.playerA || existing.playerA,
    playerB: incoming.playerB || existing.playerB,
    stage: incoming.stage || existing.stage,
    seasonYear: incoming.seasonYear || existing.seasonYear,
  };
}

export async function syncGenesisHistory(
  seasonData: SeasonData,
  options: { mode?: GenesisSyncMode } = {}
): Promise<GenesisHistory> {
  const maxMessagesPerSource = clamp(
    Number(process.env.GENESIS_HISTORY_MAX_MESSAGES || 200),
    100,
    2000
  );

  const sources = [
    WEEKLY_RANKINGS_CHANNEL_ID,
    SEASON_SUMMARY_CHANNEL_ID,
  ];

  const requestedMode = options.mode || "full";
  // Existing seasons created before incremental sync have no cursors yet.
  // Their first automatic sync establishes high-water marks with one full
  // pass; every later Generate Line/Create Thread call only reads new posts.
  const mode: GenesisSyncMode =
    requestedMode === "incremental" &&
    !seasonData.genesisHistory?.sourceCursors
      ? "full"
      : requestedMode;

  const existingCursors =
    mode === "incremental"
      ? seasonData.genesisHistory?.sourceCursors || {}
      : {};

  const fetched = await Promise.all(
    sources.map(async (sourceChannelId) => {
      const result = await fetchSourceMessages(
        sourceChannelId,
        maxMessagesPerSource,
        existingCursors,
        mode
      );
      return {
        sourceChannelId,
        messages: result.messages,
        cursors: result.cursors,
      };
    })
  );

  const extracted: GenesisHistoricalGame[] = [];
  const extractedAchievements: GenesisPostseasonAchievement[] = [];

  for (const source of fetched) {
    const chunks: DiscordMessage[][] = [];
    for (let i = 0; i < source.messages.length; i += 60) {
      chunks.push(source.messages.slice(i, i + 60));
    }

    // Parse a few chunks in parallel so a first-time sync stays within
    // serverless request limits while avoiding a large burst of model calls.
    for (let i = 0; i < chunks.length; i += 3) {
      const parsedGroups = await Promise.all(
        chunks
          .slice(i, i + 3)
          .map((chunk) =>
            parseMessageChunk(chunk, source.sourceChannelId, seasonData)
          )
      );

      for (const parsedGroup of parsedGroups) {
        for (const game of parsedGroup.games) {
          const sourceMessage = source.messages.find(
            (message) => message.id === game.sourceMessageId
          );
          if (!sourceMessage) continue;
          if (!game.teamA.trim() || !game.teamB.trim()) continue;
          if (
            !Number.isFinite(game.scoreA) ||
            !Number.isFinite(game.scoreB) ||
            game.scoreA < 0 ||
            game.scoreB < 0
          ) {
            continue;
          }

          const extractedGame: GenesisHistoricalGame = {
            id: genesisGameFingerprint(game),
            sourceChannelId: source.sourceChannelId,
            sourceMessageId: game.sourceMessageId,
            sourceTimestamp: sourceMessage.timestamp,
            seasonYear: game.seasonYear ?? undefined,
            stage: game.stage?.trim() || undefined,
            teamA: game.teamA.trim(),
            scoreA: game.scoreA,
            teamB: game.teamB.trim(),
            scoreB: game.scoreB,
            gameType: game.gameType,
            playerA: game.playerA?.trim() || undefined,
            playerB: game.playerB?.trim() || undefined,
          };

          // A final entered through the site or Discord is recorded in history
          // immediately. When the delayed weekly-results post later contains
          // that same score, attach it to the existing record instead of
          // counting the game twice in future line calculations.
          extractedGame.id =
            settledMatchupSourceGameId(seasonData, extractedGame) ||
            extractedGame.id;
          extracted.push(extractedGame);
        }

        for (const achievement of parsedGroup.postseasonAchievements) {
          const sourceMessage = source.messages.find(
            (message) => message.id === achievement.sourceMessageId
          );
          if (!sourceMessage) continue;
          if (!achievement.team?.trim() && !achievement.player?.trim()) continue;

          const seasonPart = achievement.seasonYear ?? "?";
          const identityPart = normalize(
            achievement.player?.trim() || achievement.team?.trim() || "unknown"
          );
          const id = [
            "postseason",
            seasonPart,
            achievement.type,
            identityPart,
          ].join("|");

          extractedAchievements.push({
            id,
            sourceChannelId: source.sourceChannelId,
            sourceMessageId: achievement.sourceMessageId,
            sourceTimestamp: sourceMessage.timestamp,
            seasonYear: achievement.seasonYear ?? undefined,
            team: achievement.team?.trim() || undefined,
            player: achievement.player?.trim() || undefined,
            type: achievement.type,
            label: achievement.label?.trim() || undefined,
          });
        }
      }
    }
  }

  const merged = new Map<string, GenesisHistoricalGame>();

  // Backfill finals that were settled before immediate history recording was
  // introduced. This also guarantees a newly generated line can use every
  // entered final even if the weekly Discord results post is still delayed.
  for (const matchup of seasonData.genesisPicks?.matchups || []) {
    const game = settledMatchupHistoryGame(seasonData, matchup);
    if (game) merged.set(game.id, game);
  }

  for (const existing of seasonData.genesisHistory?.games || []) {
    merged.set(existing.id, existing);
  }

  for (const game of extracted) {
    merged.set(game.id, mergeGame(merged.get(game.id), game));
  }

  const games = [...merged.values()].sort((a, b) => {
    const yearDiff = (a.seasonYear || 0) - (b.seasonYear || 0);
    if (yearDiff !== 0) return yearDiff;
    return (a.sourceTimestamp || "").localeCompare(b.sourceTimestamp || "");
  });

  const achievementMap = new Map<string, GenesisPostseasonAchievement>();
  for (const existing of seasonData.genesisHistory?.postseasonAchievements || []) {
    achievementMap.set(existing.id, existing);
  }
  for (const achievement of extractedAchievements) {
    achievementMap.set(achievement.id, achievement);
  }

  const sourceCursors =
    mode === "incremental"
      ? { ...(seasonData.genesisHistory?.sourceCursors || {}) }
      : {};

  for (const source of fetched) {
    Object.assign(sourceCursors, source.cursors);
  }

  return {
    games,
    postseasonAchievements: [...achievementMap.values()].sort((a, b) => {
      const yearDiff = (a.seasonYear || 0) - (b.seasonYear || 0);
      if (yearDiff !== 0) return yearDiff;
      return (a.sourceTimestamp || "").localeCompare(b.sourceTimestamp || "");
    }),
    sourceCursors,
    lastSyncedAt: new Date().toISOString(),
    messagesScanned: fetched.reduce(
      (sum, source) => sum + source.messages.length,
      0
    ),
    sourceCounts: Object.fromEntries(
      fetched.map((source) => [source.sourceChannelId, source.messages.length])
    ),
    lastSyncMode: mode,
  };
}

function playerForTeam(players: SeasonPlayer[], team: string) {
  const target = normalize(team);
  return players.find((player) => player.team && normalize(player.team) === target);
}

export function buildGenesisMatchupHistoryCard(
  seasonData: SeasonData,
  awayTeam: string,
  homeTeam: string,
  context?: { stage?: string; seasonYear?: number }
) {
  const awayPlayer = playerForTeam(seasonData.players, awayTeam);
  const homePlayer = playerForTeam(seasonData.players, homeTeam);
  const modelHistory = genesisModelGames(seasonData);
  const pvpGames = modelHistory.games.filter((game) => game.gameType === "pvp");

  const awayPlayerName = awayPlayer?.name;
  const homePlayerName = homePlayer?.name;
  const awayPlayerKey = normalize(awayPlayerName || "");
  const homePlayerKey = normalize(homePlayerName || "");

  const directCoachGames =
    awayPlayerName && homePlayerName
      ? pvpGames.filter((game) => {
          if (!game.playerA || !game.playerB) return false;
          const players = new Set([
            normalize(game.playerA),
            normalize(game.playerB),
          ]);
          return (
            players.has(awayPlayerKey) &&
            players.has(homePlayerKey) &&
            players.size === 2
          );
        })
      : [];

  const teamGames = pvpGames.filter((game) =>
    sameHistoricalTeamPair(game, awayTeam, homeTeam)
  );

  const selected = directCoachGames.length ? directCoachGames : teamGames;
  const scope = directCoachGames.length
    ? "Current-user PvP H2H"
    : "Team-vs-team PvP H2H";
  const currentContext = [
    context?.stage?.trim() || "",
    context?.seasonYear ? String(context.seasonYear) : "",
  ]
    .filter(Boolean)
    .join(", ");

  if (!selected.length) {
    return [
      "📊 **GENESIS MATCHUP HISTORY**",
      currentContext ? `Current matchup: **${currentContext}**` : "",
      "**" + (awayPlayerName || awayTeam) + " vs. " + (homePlayerName || homeTeam) + "**",
      "No previous PvP meeting found in Genesis history.",
    ].filter(Boolean).join("\n");
  }

  let awayWins = 0;
  let homeWins = 0;
  let awayMarginTotal = 0;

  for (const game of selected) {
    let awayScore: number;
    let homeScore: number;

    if (
      directCoachGames.length &&
      game.playerA &&
      normalize(game.playerA) === awayPlayerKey
    ) {
      awayScore = game.scoreA;
      homeScore = game.scoreB;
    } else if (
      directCoachGames.length &&
      game.playerB &&
      normalize(game.playerB) === awayPlayerKey
    ) {
      awayScore = game.scoreB;
      homeScore = game.scoreA;
    } else if (normalize(game.teamA) === normalize(awayTeam)) {
      awayScore = game.scoreA;
      homeScore = game.scoreB;
    } else {
      awayScore = game.scoreB;
      homeScore = game.scoreA;
    }

    if (awayScore > homeScore) awayWins++;
    else homeWins++;
    awayMarginTotal += awayScore - homeScore;
  }

  const last = [...selected].sort((a, b) => {
    const timestampCompare = (b.sourceTimestamp || "").localeCompare(
      a.sourceTimestamp || ""
    );
    if (timestampCompare !== 0) return timestampCompare;
    return (b.seasonYear || 0) - (a.seasonYear || 0);
  })[0];

  const awayLabel = awayPlayerName || awayTeam;
  const homeLabel = homePlayerName || homeTeam;
  const avgMargin = awayMarginTotal / selected.length;
  const avgMarginText =
    Math.abs(avgMargin) < 0.05
      ? "Even"
      : avgMargin > 0
        ? awayLabel + " +" + avgMargin.toFixed(1)
        : homeLabel + " +" + Math.abs(avgMargin).toFixed(1);

  const lastContext = [
    last.seasonYear ? String(last.seasonYear) : "",
    last.stage || "",
  ]
    .filter(Boolean)
    .join(" · ");

  return [
    "📊 **GENESIS MATCHUP HISTORY**",
    currentContext ? `Current matchup: **${currentContext}**` : "",
    "**" + awayLabel + " vs. " + homeLabel + "**",
    scope + ": **" + selected.length + "** prior meeting" + (selected.length === 1 ? "" : "s"),
    "Series: **" + awayLabel + " " + awayWins + "–" + homeWins + " " + homeLabel + "**",
    "Average scoring margin: **" + avgMarginText + "**",
    "Last meeting: **" + last.teamA + " " + last.scoreA + " – " + last.teamB + " " + last.scoreB + "**" + (lastContext ? " (" + lastContext + ")" : ""),
  ].filter(Boolean).join("\n");
}
function rating(player: SeasonPlayer | undefined, key: "overallRating" | "offenseRating" | "defenseRating") {
  const value = player?.[key];
  return typeof value === "number" && value > 0 && value <= 99 ? value : 85;
}

export function buildGenesisLine(
  seasonData: SeasonData,
  awayTeam: string,
  homeTeam: string,
  neutral: boolean,
  snapshot?: LineSnapshot,
  before = seasonData.currentWeek - 1
): GenesisLineResult {
  const awayPlayer = playerForTeam(seasonData.players, awayTeam);
  const homePlayer = playerForTeam(seasonData.players, homeTeam);

  if (!awayPlayer || !homePlayer) {
    throw new Error("Both teams must be current league teams.");
  }

  const awayOverall = rating(awayPlayer, "overallRating");
  const awayOffense = rating(awayPlayer, "offenseRating");
  const awayDefense = rating(awayPlayer, "defenseRating");
  const homeOverall = rating(homePlayer, "overallRating");
  const homeOffense = rating(homePlayer, "offenseRating");
  const homeDefense = rating(homePlayer, "defenseRating");

  const available = (n?: number) => n != null && n > 0 && n <= 99;
  const diff = (a?: number, b?: number) => available(a) && available(b) ? a! - b! : 0;
  const completeRatings = [
    awayPlayer.overallRating, awayPlayer.offenseRating, awayPlayer.defenseRating,
    homePlayer.overallRating, homePlayer.offenseRating, homePlayer.defenseRating,
  ].filter(available).length;
  const overallComponent = clamp(diff(awayPlayer.overallRating, homePlayer.overallRating) * .25, -3, 3);
  const matchupComponent = clamp((
    diff(awayPlayer.offenseRating, homePlayer.offenseRating) +
    diff(awayPlayer.defenseRating, homePlayer.defenseRating)
  ) * .07, -1.5, 1.5);
  const ratingMargin = overallComponent + matchupComponent;
  const form = coachForm(lineEvidence(seasonData, snapshot, before), awayPlayer.name, homePlayer.name);
  const historyGamesUsed = form.used;
  const rawHistoryAdjustment = form.gap + form.shared + form.direct + form.cpu;
  const historyAdjustment = clamp(rawHistoryAdjustment, -18, 18);
  const homeFieldAdjustment = neutral ? 0 : -1;
  const awayMargin = roundHalf(ratingMargin + historyAdjustment + homeFieldAdjustment);

  const averageOffense = (awayOffense + homeOffense) / 2;
  const averageDefense = (awayDefense + homeDefense) / 2;
  const projectedTotal = clamp(
    54 + (averageOffense - 85) * 0.65 - (averageDefense - 85) * 0.45,
    42,
    72
  );

  const projectedAwayScore = Math.max(
    10,
    Math.round((projectedTotal + awayMargin) / 2)
  );
  const projectedHomeScore = Math.max(
    10,
    Math.round(projectedTotal - projectedAwayScore)
  );

  // Coverage describes the two samples, never a probability of covering.
  const confidenceScore = Math.round(
    4 * completeRatings + 5 * Math.min(12, ...form.counts) +
    2 * Math.min(8, form.common + form.meetings)
  );

  const confidence =
    confidenceScore >= 75 ? "High" : confidenceScore >= 60 ? "Medium" : "Low";

  const favorite =
    awayMargin > 0 ? awayTeam : awayMargin < 0 ? homeTeam : null;
  const spread = Math.abs(awayMargin);
  const displayLine = favorite
    ? `${favorite} -${spread.toFixed(1)}`
    : "Pick'em";

  const signed = (n: number) => (n > 0 ? "+" : "") + n.toFixed(1);
  const notes = [
    `PvP games · ${awayTeam} ${form.counts[0]} / ${homeTeam} ${form.counts[1]}. Positive points favor ${awayTeam}.`,
    `Opponent-adjusted coach strength ${signed(form.gap)} · Shared opponents (${form.common}) ${signed(form.shared)} · Head-to-head (${form.meetings}) ${signed(form.direct)}.`,
    `Team ratings ${signed(ratingMargin)} · CPU losses ${signed(form.cpu)} · ${neutral ? "Neutral field 0" : "Home field −1"}.`,
    ...(Math.abs(rawHistoryAdjustment) > 18 ? ["The combined history adjustment is capped at 18 points."] : []),
    ...(Math.min(...form.counts) < 3 ? ["Limited PvP history. Coach estimates lean toward league average."] : []),
    ...(completeRatings < 6 ? ["Missing ratings are excluded from the spread. The score projection uses 85 for missing values."] : []),
  ];

  return {
    awayTeam,
    homeTeam,
    neutral,
    favorite,
    spread,
    displayLine,
    projectedAwayScore,
    projectedHomeScore,
    confidence,
    confidenceScore,
    historyGamesUsed,
    ratingMargin: Math.round(ratingMargin * 10) / 10,
    historyAdjustment: Math.round(historyAdjustment * 10) / 10,
    homeFieldAdjustment,
    calculation: {
      awayRatings: {
        overall: awayOverall,
        offense: awayOffense,
        defense: awayDefense,
      },
      homeRatings: {
        overall: homeOverall,
        offense: homeOffense,
        defense: homeDefense,
      },
      overallRatingsComponent:
        Math.round(overallComponent * 10) / 10,
      offenseDefenseMatchupComponent:
        Math.round(matchupComponent * 10) / 10,
      teamFormComponent:
        Math.round(form.shared * 10) / 10,
      coachPvpFormComponent:
        Math.round(form.gap * 10) / 10,
      directPvpComponent:
        Math.round(form.direct * 10) / 10,
      postseasonComponent: 0,
      cpuLossComponent:
        Math.round(form.cpu * 10) / 10,
      historyBeforeCap:
        Math.round(rawHistoryAdjustment * 10) / 10,
      historyAfterCap:
        Math.round(historyAdjustment * 10) / 10,
      homeFieldComponent: homeFieldAdjustment,
      finalAwayMargin: awayMargin,
    },
    notes,
  };
}

export function genesisStarterMessage(
  threadName: string,
  line: GenesisLineResult
) {
  const context = [line.stage?.trim() || "", line.seasonYear]
    .filter(Boolean)
    .join(", ");

  return [
    `🏈 **${threadName}**`,
    ...(context ? [`Stage: **${context}**`] : []),
    "",
    "📈 **GENESIS LINE**",
    `**${line.displayLine}**`,
    `Projected: **${line.awayTeam} ${line.projectedAwayScore} – ${line.homeTeam} ${line.projectedHomeScore}**`,
    `Data coverage: **${line.confidence} (${line.confidenceScore}%)**`,
    `History: ${line.historyGamesUsed} relevant PvP game${line.historyGamesUsed === 1 ? "" : "s"} used`,
  ].join("\n");
}
