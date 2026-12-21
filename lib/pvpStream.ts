import type { SupabaseClient } from "@supabase/supabase-js";
import { genesisRoom } from "./genesisRelease";
import { leagueServer } from "./leagueGuild";
import { PVP_PARENT_CHANNEL_ID } from "./discordPvpThreads";
import type { GenesisPickMatchup as Game, SeasonData } from "./season";
import { getCache } from "@vercel/functions";

export const snowflake = (id: unknown): id is string =>
  typeof id === "string" && /^[1-9]\d{15,20}$/.test(id);
export function streamProvider(content: string): "Twitch" | "YouTube" | null {
  for (const raw of content.match(/https?:\/\/[^\s<>"`]+/gi) ?? []) {
    try {
      const url = new URL(raw.replace(/[).,!;\]}]+$/, ""));
      if (url.username || url.password || url.port) continue;
      const host = url.hostname.replace(/^(www|m|music)\./, "");
      const path = url.pathname.replace(/\/$/, "");
      if (
        host === "twitch.tv" &&
        /^\/[a-z\d_]{2,25}$/i.test(path) &&
        !/^\/(directory|downloads|settings|jobs|videos|clips|search|subscriptions|login|signup|inventory|products|turbo|wallet)$/i.test(
          path,
        )
      )
        return "Twitch";
      const id =
        host === "youtu.be"
          ? path.slice(1)
          : host === "youtube.com"
            ? path === "/watch"
              ? url.searchParams.get("v")
              : path.match(/^\/(?:live|embed)\/([\w-]+)$/)?.[1]
            : null;
      if (
        (id && /^[\w-]{11}$/.test(id)) ||
        (host === "youtube.com" &&
          /^\/(?:@[\w.-]+|(?:channel|user|c)\/[\w.-]+)\/live$/i.test(path))
      )
        return "YouTube";
    } catch {
      continue;
    }
  }
  return null;
}
export type Message = {
  edited_timestamp?: string | null;
  id: string;
  channel_id: string;
  timestamp: string;
  content?: string;
  author?: { id: string; bot?: boolean };
  webhook_id?: string;
  type: number;
  flags?: number;
};
export function eligibleMessage(msg: Message, m: Game, since: number) {
  const at = Date.parse(msg.timestamp);
  return (
    !!msg.author &&
    snowflake(msg.author.id) &&
    !msg.author.bot &&
    !msg.webhook_id &&
    msg.channel_id === m.threadId &&
    [0, 19].includes(msg.type) &&
    !((msg.flags ?? 0) & 16384) &&
    at >= since &&
    at <= Date.now() + 5000
  );
}
export async function findStream(
  messages: Message[],
  m: Game,
  since: number,
  authorize: (user: string) => Promise<boolean>,
) {
  for (const msg of messages
    .slice()
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))) {
    if (!msg.author || !eligibleMessage(msg, m, since)) continue;
    const at = Date.parse(msg.timestamp);
    const provider = streamProvider(msg.content || "");
    if (provider && (await authorize(msg.author.id))) return { provider, at };
  }
  return null;
}
export type Stream = NonNullable<Awaited<ReturnType<typeof findStream>>>;
export async function readDiscord(path: string) {
  const result = await fetch("https://discord.com/api/v10" + path, {
    headers: { Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim() },
    signal: AbortSignal.timeout(2600),
    redirect: "error",
    cache: "no-store",
  });
  if (!result.ok) throw Error("Discord read failed " + result.status);
  return result.json();
}
export async function verifyThread(m: Game) {
  if (!snowflake(m.threadId)) throw Error("Invalid thread");
  const cache = getCache();
  const key = "genesis-pvp-parent/" + m.threadId;
  const guild = await leagueServer();
  if (!guild) throw Error("Missing league server");
  if ((await cache.get(key).catch(() => null)) === guild) return guild;
  const channel = await readDiscord("/channels/" + m.threadId);
  if (
    channel.id !== m.threadId ||
    channel.parent_id !== PVP_PARENT_CHANNEL_ID ||
    channel.guild_id !== guild ||
    ![11, 12].includes(channel.type) ||
    channel.thread_metadata?.archived
  )
    throw Error("Invalid PvP channel");
  await cache.set(key, guild, { ttl: 600 }).catch(() => {});
  return guild;
}
async function allowed(
  db: SupabaseClient,
  room: SeasonData,
  m: Game,
  guild: string,
  id: string,
) {
  const { data: link, error } = await db
    .from("discord_links")
    .select("user_id")
    .eq("discord_user_id", id)
    .maybeSingle();
  if (error) throw Error("Link lookup failed");
  if (link) {
    const { data: owner, error: ownerError } = await db
      .from("seasons")
      .select("user_id")
      .eq("id", genesisRoom)
      .maybeSingle();
    if (ownerError) throw Error("Owner lookup failed");
    if (owner?.user_id === link.user_id) return true;
    const { data: participant, error: participantError } = await db
      .from("season_participants")
      .select("player_name")
      .eq("season_id", genesisRoom)
      .eq("user_id", link.user_id)
      .maybeSingle();
    if (participantError) throw Error("Team lookup failed");
    if (participant) {
      const players = room.players.filter(
        (p) => p.name.toLowerCase() === participant.player_name.toLowerCase(),
      );
      return (
        players.length === 1 &&
        [m.awayTeam, m.homeTeam].includes(players[0].team || "")
      );
    }
  }
  const roles = [m.awayTeam, m.homeTeam]
    .map((t) => room.discordTeamRoleIds?.[t])
    .filter(snowflake);
  const member = await readDiscord("/guilds/" + guild + "/members/" + id);
  return (
    member.user?.id === id &&
    Array.isArray(member.roles) &&
    roles.some((role) => member.roles.includes(role))
  );
}

// Use a short-lived cursor, never cache chat text, author IDs or stream URLs.
// A wager check must not consume a positive result before the timer records it.
export async function scanStream(
  db: SupabaseClient,
  room: SeasonData,
  m: Game,
  guild: string,
  discussion?: Message[],
) {
  const since = Math.max(Date.parse(m.createdAt), m.watch?.since ?? Date.now());
  const key = "genesis-stream/" + m.threadId + "/" + since;
  const cache = getCache();
  const cached = await cache.get(key).catch(() => null);
  let cursor = snowflake(cached)
    ? cached
    : String(BigInt(Math.floor(since) - 1420070400000) << BigInt(22));
  // Only the timer collects scheduling messages. A wager can advance the stream
  // cursor between ticks, so include a short overlapping window in the same GET.
  // Keep the original cursor for stream detection and never persist chat content.
  const streamCursor = BigInt(cursor);
  const floor = Math.max(
    since,
    m.watch?.kickoffSince ?? Date.now(),
    Date.now() - 5 * 60000,
  );
  if (discussion && !m.scheduledKickoffAt) {
    const overlap = BigInt(Math.floor(floor) - 1420070400000) << BigInt(22);
    if (overlap < streamCursor) cursor = String(overlap);
  }
  const auth = new Map<string, Promise<boolean>>();
  for (let i = 0; i < 5; i++) {
    const messages: Message[] = await readDiscord(
      "/channels/" + m.threadId + "/messages?limit=100&after=" + cursor,
    );
    if (!Array.isArray(messages)) throw Error("Cannot read thread");
    if (!messages.length) return null;
    if (discussion && !m.scheduledKickoffAt)
      for (const msg of messages)
        if (
          snowflake(msg.id) &&
          !msg.edited_timestamp &&
          eligibleMessage(msg, m, floor)
        )
          discussion.push(msg);
    const unseen = !discussion
      ? messages
      : messages.filter(
          (msg) => snowflake(msg.id) && BigInt(msg.id) > streamCursor,
        );
    const stream = await findStream(unseen, m, since, (id) => {
      if (!auth.has(id)) auth.set(id, allowed(db, room, m, guild, id));
      return auth.get(id)!;
    });
    if (stream) return stream;
    for (const msg of messages)
      if (snowflake(msg.id) && BigInt(msg.id) > BigInt(cursor)) cursor = msg.id;
    if (BigInt(cursor) > streamCursor)
      await cache.set(key, cursor, { ttl: 86400 }).catch(() => {});
    if (messages.length < 100) return null;
  }
  throw Error("Finishing chat backlog");
}
