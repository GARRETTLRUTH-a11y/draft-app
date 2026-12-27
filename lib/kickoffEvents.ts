import type { SupabaseClient } from "@supabase/supabase-js";
import type { GenesisPickMatchup as Game } from "./season";
import { GENESIS_ROLE_ID } from "./discordPvpThreads";
import { leagueServer } from "./leagueGuild";
import { readDiscord, snowflake, verifyThread } from "./pvpStream";
import { titleGames } from "./pvpTitles";
import { patchMatch } from "./pvpWatch";
import { readWagerRoom, replace } from "./wagerStore";
import { eventCover } from "./eventCover";
import { action, owned, type Event } from "./kickoffEventPlan";

async function send(path: string, method: string, body: object) {
  const r = await fetch("https://discord.com/api/v10" + path, {
    method,
    headers: {
      Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
      "Content-Type": "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(4500),
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error("Discord " + r.status);
  return r.json();
}

export async function syncKickoffEvents(db: SupabaseClient) {
  const row = await readWagerRoom(db);
  if (!row) return;
  const room = row.season_data;
  const games = titleGames(room);
  const bot = process.env.DISCORD_APPLICATION_ID?.trim();
  const guild = await leagueServer();
  if (!snowflake(guild) || !snowflake(bot)) return;
  const path = "/guilds/" + guild + "/scheduled-events";
  let list: Event[] = [];
  let available = false;
  try {
    const events = await readDiscord(path);
    if (Array.isArray(events)) {
      list = events;
      available = true;
    }
  } catch {
    console.warn("Genesis kickoff event list unavailable");
  }
  let updates = 0,
    errors = 0;
  // Work only with previously tracked Genesis threads, including the previous week after an advance.
  const all = room.genesisPicks?.matchups ?? [];
  if (available)
    for (const e of list) {
      const previous = all.find(
        (g) =>
          g.discordKickoff?.eventId === e.id &&
          owned(e, bot, guild, g.threadId),
      );
      if (
        previous &&
        !games.some((g) => g.threadId === previous.threadId) &&
        snowflake(e.id)
      ) {
        await send(path + "/" + e.id, "PATCH", {
          status: e.status === 2 ? 3 : 4,
        }).catch(() => {
          errors++;
        });
      }
    }
  const now = Date.now();
  const ordered = games
    .slice()
    .sort(
      (a, b) =>
        (Date.parse(a.scheduledKickoffAt || "") || Infinity) -
        (Date.parse(b.scheduledKickoffAt || "") || Infinity),
    );
  for (const game of ordered) {
    if (Date.now() - now > 24000) break;
    const matches = list.filter((e) => owned(e, bot, guild, game.threadId));
    if (matches.length > 1) continue;
    const event = matches[0];
    if (event && !snowflake(event.id)) continue;
    const op = action(game, event, Date.now());
    if (op === "skip" || (op !== "notify" && !available)) continue;
    try {
      if ((await verifyThread(game)) !== guild) continue;
      const current = await readWagerRoom(db);
      if (!current) continue;
      const g = titleGames(current.season_data).find(
        (x) => x.id === game.id && x.threadId === game.threadId,
      );
      if (
        !g ||
        action(g, event, Date.now()) !== op ||
        (g.discordKickoff?.lease || 0) > Date.now()
      )
        continue;
      const lease = Date.now() + 40000;
      const claimed = { ...g, discordKickoff: { ...g.discordKickoff, lease } };
      if (
        !(await replace(db, current, patchMatch(current.season_data, claimed)))
      )
        continue;
      const location =
        "https://discord.com/channels/" + guild + "/" + g.threadId;
      const at = Date.parse(g.scheduledKickoffAt || "");
      const name = ("🏈 " + g.awayTeam + " vs " + g.homeTeam).slice(0, 100);
      let eventId = event?.id;
      if (op === "create" || op === "update") {
        const image = await eventCover(g.awayTeam, g.homeTeam);
        const fresh = await readWagerRoom(db);
        const latest =
          fresh &&
          titleGames(fresh.season_data).find(
            (x) => x.id === g.id && x.discordKickoff?.lease === lease,
          );
        if (
          !latest ||
          latest.scheduledKickoffAt !== g.scheduledKickoffAt ||
          action(latest, event, Date.now()) !== op
        )
          continue;
        const body = {
          name,
          entity_metadata: { location },
          description:
            "Genesis Dynasty · " +
            room.seasonYear +
            " · Week " +
            (room.currentWeek - 1) +
            "\nGame thread and stream: " +
            location,
          scheduled_start_time: new Date(at).toISOString(),
          scheduled_end_time: new Date(at + 90 * 60000).toISOString(),
          image,
        };
        const saved =
          event && snowflake(event.id)
            ? await send(path + "/" + event.id, "PATCH", body)
            : await send(path, "POST", {
                ...body,
                entity_type: 3,
                privacy_level: 2,
              });
        if (
          !snowflake(saved.id) ||
          !owned(saved, bot, guild, g.threadId) ||
          !saved.image ||
          Date.parse(saved.scheduled_start_time) !== at
        )
          throw Error("event verification");
        eventId = saved.id;
      } else if (op === "close" && event && snowflake(event.id)) {
        await send(path + "/" + event.id, "PATCH", {
          status: event.status === 2 ? 3 : 4,
        });
        eventId = undefined;
      } else if (op === "notify") {
        const content =
          "<@&" +
          GENESIS_ROLE_ID +
          "> 🏈 **" +
          g.awayTeam +
          " vs " +
          g.homeTeam +
          "** · Scheduled kickoff now!" +
          (g.watch?.stream?.url ? "\nWatch live: " + g.watch.stream.url : "");
        const msg = await send(
          "/channels/" + g.threadId + "/messages",
          "POST",
          {
            content,
            nonce: "kick" + g.threadId,
            enforce_nonce: true,
            allowed_mentions: { parse: [], roles: [GENESIS_ROLE_ID] },
          },
        );
        if (!snowflake(msg.id) || msg.channel_id !== g.threadId)
          throw Error("alert verification");
        if (!msg.mention_roles?.includes(GENESIS_ROLE_ID))
          console.warn("Genesis kickoff role mention unavailable");
      }
      for (let i = 0; i < 3; i++) {
        const fresh = await readWagerRoom(db);
        if (!fresh) break;
        const live = fresh.season_data.genesisPicks?.matchups.find(
          (m) => m.id === g.id && m.discordKickoff?.lease === lease,
        );
        if (!live) break;
        const saved: Game = {
          ...live,
          discordKickoff: {
            eventId,
            notified:
              op === "notify"
                ? g.scheduledKickoffAt
                : live.discordKickoff?.notified,
          },
        };
        if (await replace(db, fresh, patchMatch(fresh.season_data, saved)))
          break;
      }
      updates++;
    } catch (err) {
      errors++;
      console.warn(
        "Genesis kickoff " + op + " deferred",
        err instanceof Error && /^Discord \d+$/.test(err.message)
          ? err.message
          : "unverified",
      );
    }
  }
  console.info(
    "Genesis kickoff events",
    JSON.stringify({
      scheduled: games.filter(
        (g) => action(g, undefined, Date.now()) === "create",
      ).length,
      existing: list.filter((e) =>
        games.some((g) => owned(e, bot, guild, g.threadId)),
      ).length,
      updates,
      errors,
    }),
  );
}
