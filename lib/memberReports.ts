import {readPublishedWeek} from "./weeklyMirror";
import { getCache } from "@vercel/functions";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { memberAccess } from "./memberAccess";
import type { SeasonData } from "./season";
import { connectDynasty, snapshotFrom } from "./readDynasty";
import { recruitingFrom } from "./readRecruiting";
import { buildCenter } from "./recruiting";
import { buildTeams } from "./teamDashboard";
import { historySource } from "./historySource";
import { leagueHistory } from "./leagueHistory";
import { trophyCase } from "./legacy";
import { legacyFeed } from "./legacyFeed";
import { buildNews, headlines, rankingWeeks } from "./newsroom";
import { leagueStats } from "./leagueStats";
import { ReviewError } from "./dynasty";

import { readWeeklyAwards } from "./weeklyAwards";
import { gameDay } from "./gameDay";
import { readPrograms, issue, coachProfiles } from "./programs";
type Report =
  | "programs"
  | "sportscenter"
  | "coaches"
  | "gameday"
  | "teams"
  | "recruiting"
  | "newsroom"
  | "stats"
  | "history"
  | "legacy"
  | "awards";
const response = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const pending = new Map<string, Promise<unknown>>();
// Share only projected league results. Keep the full room, raw API and individual
// membership out of the runtime cache, even when a coach navigates across tabs.
export async function cached<T>(
  key: string,
  read: () => Promise<T>,
): Promise<T> {
  const cache = getCache();
  const entry = await cache.get(key).catch(() => null);
  if (typeof entry === "string") {
    try {
      return JSON.parse(
        gunzipSync(Buffer.from(entry, "base64")).toString(),
      ) as T;
    } catch {
      /* refetch */
    }
  }
  const active = pending.get(key);
  if (active) return active as Promise<T>;
  const task = read()
    .then(async (value) => {
      await cache
        .set(key, gzipSync(JSON.stringify(value)).toString("base64"), {
          ttl: key.startsWith("genesis-box-") ? 86400 : 240,
        })
        .catch(() => {});
      return value;
    })
    .finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

type Source = Awaited<ReturnType<typeof connectDynasty>>;
export async function readStats(
  source: Source,
  teams: ReturnType<typeof buildTeams>,
) {
  const api = source.api;
  const query = { period: "current" };
  const [schools, players, watch] = await Promise.all([
    api.listTeamStats(query).catch(() => null),
    api.listPlayerStats(query).catch(() => null),
    api.listHeismanWatch(query).catch(() => null),
  ]);
  return leagueStats(
    {
      ...source.league,
      data: { ...source.league.data, season_text: teams.label },
    },
    teams.teams,
    schools,
    players,
    watch,
  );
}

async function reportData(
  kind: Report,
  room: SeasonData,
  league: number,
  source: Source,
  week?: number,
) {
  const key =
    "genesis-member-v11/" +
    league +
    "/" +
    source.league.data_version +
    "/" +
    createHash("sha256")
      .update(
        JSON.stringify([
          room.seasonYear,
          room.cpuTerms,
          room.coachEvents,
          room.currentWeek,
          room.players.map((p) => [p.name, p.team]),
          room.genesisHistory,
          room.genesisPicks?.matchups.map((m) => [
            m.id,
            m.status,
            m.isGameOfWeek,
            m.awayLine,
            m.finalAwayScore,
            m.finalHomeScore,
            m.ruling,
            m.scheduledKickoffAt,
            m.neutral,
          ]),
        ]),
      )
      .digest("hex");
  const archiveWeek =
    kind === "sportscenter" || kind === "recruiting" ? week : undefined;
  const center = () =>
    cached(key + "/recruiting/" + (archiveWeek ?? "now"), async () =>
      buildCenter(
        await recruitingFrom(
          {
            ...source,
            calendar: () => source.calendar(true),
          },
          archiveWeek,
        ),
        room,
        league,
      ),
    );
  if (kind === "recruiting") return { ...(await center()), poll: null };
  if (kind === "programs" || kind === "sportscenter")
    return cached(key + "/" + kind + "/" + (week ?? "now"), async () => {
      const [snap, board] = await Promise.all([
        snapshotFrom(source, true),
        center().catch(() => null),
      ]);
      if (kind === "programs")
        return readPrograms(
          source,
          snap,
          buildTeams(room, snap, league),
          board,
        );
      const news = buildNews(room, snap, league);
      const selected = week ?? Math.max(0,news.week-1);
      const awards = await cached(key + "/awards/" + selected, () =>
        readWeeklyAwards(source, snap, room, league, board, selected, cached),
      );
      return issue(news, board, awards);
    });
  if (kind === "awards")
    return cached(key + "/awards/" + (week ?? "last"), async () => {
      const [snap, board] = await Promise.all([
        snapshotFrom(source, true),
        center().catch(() => null),
      ]);
      return readWeeklyAwards(source, snap, room, league, board, week, cached);
    });
  if (kind === "newsroom")
    return cached(key + "/news-v4", async () => {
      const [snap, board] = await Promise.all([
        snapshotFrom(source, true),
        center().catch(() => null),
      ]);
      const news = buildNews(room, snap, league);
      return {
        ...news,
        stories: [],
        published: await readPublishedWeek(news.season,news.week).catch(()=>null),
        recruiting: board?.version === news.version ? headlines(board) : null,
        lastCheck: null,
        pause: null,
      };
    });
  if (kind === "gameday")
    return cached(key + "/gameday/" + (week ?? "now"), async () => {
      const snap = await snapshotFrom(source, true);
      const stats = await cached(key + "/stats", () =>
        readStats(source, buildTeams(room, snap, league)),
      ).catch(() => null);
      return gameDay(source, snap, room, league, stats, week);
    });
  if (kind === "teams" || kind === "stats") {
    const teams = await cached(key + "/teams", async () =>
      buildTeams(room, await snapshotFrom(source, true), league),
    );
    if (kind === "teams") return teams;
    return cached(key + "/stats", () => readStats(source, teams));
  }
  const data = await cached(key + "/records", async () => {
    const snap = await snapshotFrom(source, true);
    const records = await historySource(source, snap.schedule, snap.standings);
    const history = leagueHistory(room, snap, records, league);
    const legacy = legacyFeed(room, history, records, snap.members.data, null);
    const weeks =
      history.week !== null && history.week <= 15
        ? rankingWeeks(room, snap, league)
        : [];
    return {
      legacy,
      history: { ...history, weeks, storage: false, archived: [] },
    };
  });
  if (kind === "coaches")
    return cached(key + "/coaches", async () => {
      const [c, n] = await Promise.all([
        center().catch(() => null),
        snapshotFrom(source, true)
          .then((s) => buildNews(room, s, league))
          .catch(() => null),
      ]);
      return coachProfiles(data.legacy, c, n);
    });
  return data[kind];
}

export async function memberReport(request: Request, kind: Report) {
  if (!request.headers.get("authorization"))
    return response({ error: "Sign in to Genesis." }, 401);
  try {
    const access = await memberAccess(request);
    if (!access || !("season_data" in access.data) || !access.data.season_data)
      return response(
        { error: "Sign in with an account that belongs to this league." },
        403,
      );
    const room = access.data.season_data as SeasonData;
    const league = Number(process.env.GENESIS_LEAGUE_ID);
    const source = await connectDynasty(
      league,
      process.env.DYNASTY_API_KEY!.trim(),
    );
    const requested =
      kind === "awards" ||
      kind === "gameday" ||
      kind === "sportscenter" ||
      kind === "recruiting"
        ? new URL(request.url).searchParams.get("week")
        : null;
    if (requested !== null && !/^(?:[0-9]|1[0-5])$/.test(requested))
      return response({ error: "Choose a regular season week." }, 400);
    const result = await reportData(
      kind,
      room,
      league,
      source,
      requested === null ? undefined : Number(requested),
    );
    if (
      kind === "recruiting" &&
      requested !== null &&
      new URL(request.url).searchParams.get("classes") === "1" &&
      "tables" in result
    )
      return response({
        season: room.seasonYear,
        table: result.tables.find((t) => t.week === Number(requested)) ?? null,
      });
    // Resolve the personal view only after the shared league cache.
    if (
      kind === "legacy" &&
      "trophies" in result &&
      new URL(request.url).searchParams.get("view") === "case"
    ) {
      const players = room.players.filter(
        (p) =>
          p.name.trim().toLowerCase() ===
          access.playerName?.trim().toLowerCase(),
      );
      const player = players.length === 1 ? players[0] : null;
      if (!player?.team)
        return response(
          { error: "Claim a team to see your trophy case." },
          403,
        );
      const data = trophyCase(result, player.name, player.team);
      return data
        ? response(data)
        : response({ error: "Coach history unavailable." }, 404);
    }
    if (kind === "teams" || kind === "programs") {
      const matches = room.players.filter(
        (p) =>
          p.name.trim().toLowerCase() ===
          access.playerName?.trim().toLowerCase(),
      );
      return response({
        ...result,
        myTeam: matches.length === 1 ? matches[0].team : null,
        ...(kind === "programs"
          ? {
              coaches: Object.fromEntries(
                room.players
                  .filter((p) => p.team && !/[<>@]|\d{15}/.test(p.name))
                  .map((p) => [p.team, p.name]),
              ),
            }
          : {}),
      });
    }
    return response(result);
  } catch (e) {
    return response(
      {
        error:
          e instanceof ReviewError
            ? e.message
            : "Dynasty data is unavailable right now. Refresh in a moment.",
      },
      503,
    );
  }
}
