import type { Slate } from "./rtaGame";
import type { SupabaseClient } from "@supabase/supabase-js";
import { genesisRoom, weeklyRelease } from "./genesisRelease";
import { latest } from "./genesisStore";
import { updateStore } from "./opsJournal";
import { leagueServer } from "./leagueGuild";
import { discoverWeekChannels } from "./discordWeekChannels";
import { readWagerRoom } from "./wagerStore";
import { weeklyBundle } from "./memberWeek";
import {
  boardMessage,
  boardKey,
  selectBoard,
  type BoardPost,
} from "./rtaBoard";
import type { SeasonData } from "./season";

type Snapshot = Parameters<typeof weeklyBundle>[1];
type Result = "posted" | "pending" | "already" | "skipped";
type GameState = { slate?: Slate; at: number; teams: [number, string][] };
type RecordState = { message?: string; game?: GameState };
const valid = (id?: string): id is string =>
  !!id && /^[1-9]\d{15,20}$/.test(id);

export function gameState(
  room: SeasonData,
  ready: number[],
  at: number,
): GameState {
  return {
    at,
    teams: room.players
      .filter((p) => p.team && ready.includes(p.id))
      .map((p) => [p.id, p.team!]),
  };
}
export function inGame(room: SeasonData, snap?: GameState, now = Date.now()) {
  if (!snap || now - snap.at > 3600000) return undefined;
  return room.players
    .filter((p) =>
      snap.teams.some(([id, team]) => id === p.id && team === p.team),
    )
    .map((p) => p.id);
}

function discord(channel: string, token: string, request = fetch) {
  return async (method: string, suffix: string, body?: object) => {
    const r = await request(
      "https://discord.com/api/v10/channels/" + channel + "/messages" + suffix,
      {
        method,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
        headers: {
          Authorization: "Bot " + token,
          "Content-Type": "application/json",
        },
        body: body && JSON.stringify(body),
      },
    );
    if (!r.ok)
      throw Error("Discord board " + method + " failed (" + r.status + ")");
    return r.json();
  };
}

type Delivery = {
  app: string;
  channel: string;
  token: string;
  message?: string;
  allowCreate?: boolean;
  ready?: number[];
  slate?: Slate;
};
// A periodic sync may only edit this week's own bot message. Never turn a
// read failure into a POST. Only explicit commissioner actions can create.
export async function deliverBoard(
  room: SeasonData,
  options: Delivery,
  request = fetch,
) {
  const { app, channel, message, token, allowCreate, ready } = options;
  if (!valid(app) || !valid(channel) || !token || (message && !valid(message)))
    throw Error("Board settings");
  const api = discord(channel, token, request);
  let messages: BoardPost[];
  if (message) {
    try {
      messages = [await api("GET", "/" + message)];
      if (
        messages[0]?.id !== message ||
        !selectBoard(messages, room, app, channel)
      )
        throw Error("Unexpected weekly board");
    } catch (e) {
      if (!(e instanceof Error && e.message.endsWith("(404)"))) throw e;
      messages = await api("GET", "?limit=100");
    }
  } else messages = await api("GET", "?limit=100");
  const prior = selectBoard(messages, room, app, channel);
  if (!prior && !allowCreate) return { status: "skipped" as const };
  const payload = boardMessage(room, ready, undefined, options.slate);
  if (prior && prior.content === payload.content && !prior.embeds?.length)
    return { status: "already" as const, id: prior.id };
  const result: BoardPost = prior
    ? await api("PATCH", "/" + prior.id, {
        content: payload.content,
        embeds: [],
        components: payload.components,
        allowed_mentions: payload.allowed_mentions,
      })
    : await api("POST", "", payload);
  if (
    !valid(result.id) ||
    result.channel_id !== channel ||
    result.author?.id !== app ||
    (prior && prior.id !== result.id) ||
    result.content !== payload.content ||
    result.embeds?.length
  )
    throw Error("Discord board unconfirmed");
  return { status: "posted" as const, id: result.id };
}

export async function refreshBoard(
  db: SupabaseClient,
  room: SeasonData,
  options: { game?: GameState; roomOnly?: boolean; create?: boolean } = {},
): Promise<Result> {
  if (!weeklyRelease()) return "skipped";
  try {
    const app = process.env.DISCORD_APPLICATION_ID?.trim(),
      channel = process.env.DISCORD_CHANNEL_ID?.trim(),
      token = process.env.DISCORD_BOT_TOKEN?.trim();
    if (!valid(app) || !valid(channel) || !token)
      throw Error("Missing Discord settings");
    const guild = await leagueServer();
    if (
      !guild ||
      (await discoverWeekChannels(guild, token)).advance !== channel
    )
      throw Error("Unverified advance channel");
    const path = "rta-board/" + channel + "/" + boardKey(room);
    const game = options.game;
    if (game)
      await updateStore<RecordState>(db, path, (old) =>
        old?.game &&
        (old.game.at > game.at ||
          (old.game.at === game.at &&
            old.game.slate &&
            JSON.stringify(old.game.slate.nextPvp) ===
              JSON.stringify(game.slate?.nextPvp)))
          ? null
          : { ...old, game },
      );
    // Fetch the current roster after resolving the channel. If two coaches
    // check in together, reconcile once more after the edit before returning.
    for (let attempt = 0; attempt < 3; attempt++) {
      const [row, record] = await Promise.all([
        readWagerRoom(db),
        latest<RecordState>(db, path),
      ]);
      if (!row || boardKey(row.season_data) !== boardKey(room))
        return "skipped";
      const state = record.value;
      const result = await deliverBoard(row.season_data, {
        app,
        channel,
        token,
        message: state?.message,
        allowCreate: options.create,
        slate: state?.game?.slate,
        ready: options.roomOnly
          ? undefined
          : inGame(row.season_data, state?.game),
      });
      if (!result.id) return result.status;
      if (result.id !== state?.message)
        await updateStore<RecordState>(db, path, (old) => ({
          ...old,
          message: result.id,
        }));
      if (result.status === "already") return "already";
      const [current, updated] = await Promise.all([
        db.from("seasons").select("updated_at").eq("id", genesisRoom).maybeSingle(),
        latest<RecordState>(db, path),
      ]);
      if (
        !current.error && current.data?.updated_at === row.updated_at &&
        updated.value?.game?.at === state?.game?.at
      ) {
        console.info(
          "Genesis RTA board updated in #advance-time",
          boardKey(room),
          "next PvPs",
          state?.game?.slate?.nextPvp?.length ?? "unavailable",
        );
        return "posted";
      }
    }
  } catch (e) {
    console.warn(
      "Genesis RTA board refresh deferred",
      e instanceof Error &&
        /^Discord board (PATCH|GET|POST) failed \(\d+\)$/.test(e.message)
        ? e.message
        : "",
    );
  }
  return "pending";
}

export async function postReady(
  db: SupabaseClient,
  room: SeasonData,
  id: number,
): Promise<Result> {
  if (!room.players.some((p) => p.id === id)) return "skipped";
  return refreshBoard(db, room);
}

export async function sweepReady(
  db: SupabaseClient,
  room: SeasonData,
  snap: Snapshot | undefined,
  league: number,
): Promise<Result> {
  let game: GameState | undefined;
  try {
    const week = snap && weeklyBundle(room, snap, league, Date.now(), true);
    if (
      week &&
      week.year === room.seasonYear &&
      week.stage === room.currentWeek
    ) {
      const at = Date.parse(week.syncedAt);
      game = gameState(room, week.gameReady, at);
      game.slate = {
        at,
        year: week.year,
        stage: week.stage,
        byes: week.byes,
        games: week.games,
        nextPvp: week.nextPvp,
      };
    }
  } catch {
    /* Retain the last aligned same-week snapshot during a brief outage. */
  }
  return refreshBoard(db, room, { game });
}
