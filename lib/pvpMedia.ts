import type { SupabaseClient } from "@supabase/supabase-js";
import type { GenesisPickMatchup as Game, SeasonData } from "./season";
import {
  allowed,
  eligibleMessage,
  readDiscord,
  snowflake,
  verifyThread,
  type Message,
} from "./pvpStream";
import { streamLink } from "./broadcast";
import { titleGames } from "./pvpTitles";
import { syncTitles } from "./pvpTitleSync";
import { readWagerRoom } from "./wagerStore";
import { getCache } from "@vercel/functions";

type MediaMessage = Message & {
  pinned?: boolean;
  attachments?: { filename: string; content_type?: string }[];
  embeds?: { title?: string; url?: string; video?: { url?: string } }[];
};
export const streamHeader = "🔒 **GENESIS PICKS CLOSED — GAME STARTED**";

// /stream saves the submitted URL before Discord timestamps its announcement.
// Bot posts must match the format and the exact URL recorded for this game.
function streamAnnouncement(msg: MediaMessage, game: Game, app: string) {
  const url = game.watch?.stream?.url;
  if (!url || msg.author?.id !== app || !msg.author.bot || msg.webhook_id)
    return false;
  const [line, header] = (msg.content ?? "").split("\n");
  const match = line.match(/^📺 <@!?\d+> posted the game stream: (.+)$/);
  return header === streamHeader && match?.[1] === url;
}

const highlight = /\b(?:highlights?|recap|reel|film room|game clips?)\b/i;
const clip =
  /https?:\/\/(?:(?:www\.|m\.)?youtube\.com\/shorts\/[\w-]{11}|clips\.twitch\.tv\/[\w-]+|(?:www\.)?twitch\.tv\/(?:videos\/\d+|[\w-]+\/clip\/[\w-]+)|(?:www\.)?streamable\.com\/[\w-]+|cdn\.discordapp\.com\/attachments\/\d+\/\d+\/[^\s?#]+\.(?:mp4|mov|webm))(?=[/?#\s>.,!)]|$)/i;
export async function threadMedia(
  messages: MediaMessage[],
  game: Game,
  app: string,
  authorize: (id: string) => Promise<boolean>,
) {
  const selected = new Map<string, MediaMessage>();
  const auth = new Map<string, Promise<boolean>>();
  for (const msg of [...messages].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
  )) {
    const author = msg.author;
    if (!author || !snowflake(msg.id)) continue;
    const own = author.bot && author.id === app;
    if (
      !eligibleMessage(
        own ? { ...msg, author: { ...author, bot: false } } : msg,
        game,
        Date.parse(game.createdAt),
      )
    )
      continue;
    if (own && streamAnnouncement(msg, game, app)) {
      selected.set("stream", msg);
      continue;
    }
    const video = msg.attachments?.find(
      (a) =>
        a.content_type?.startsWith("video/") ||
        (!a.content_type && /\.(mp4|mov|m4v|webm)$/i.test(a.filename)),
    );
    const body = msg.content ?? "";
    const label = highlight.test(
      [
        body,
        video?.filename?.replace(/_/g, " "),
        ...(msg.embeds?.map((e) => e.title) ?? []),
      ].join(" "),
    );
    const link = streamLink(body);
    const extra =
      clip.test(body) ||
      !!(
        own && msg.embeds?.some((e) => e.video?.url || streamLink(e.url ?? ""))
      );
    if (!video && !link && !extra) continue;
    const at = Date.parse(msg.timestamp);
    const tracked =
      link &&
      game.watch?.stream?.url === link.url &&
      game.watch.stream.at === at;
    const afterFinal =
      game.status === "settled" && at >= Date.parse(game.settledAt ?? "");
    const postgame =
      !!video ||
      extra ||
      (link?.provider === "YouTube" && !link.url.endsWith("/live"));
    const kind = tracked
      ? "stream"
      : postgame && (label || afterFinal || (video && game.status === "locked"))
        ? "highlight"
        : link && !afterFinal && !label
          ? "stream"
          : null;
    if (!kind || (own && (!label || kind !== "highlight"))) continue;
    if (!own) {
      if (!auth.has(author.id)) auth.set(author.id, authorize(author.id));
      if (!(await auth.get(author.id))) continue;
    }
    if (!selected.has(kind) || tracked) selected.set(kind, msg);
  }
  return {
    pins: [...selected.values()].filter((m) => !m.pinned),
    highlight: selected.get("highlight"),
  };
}

export async function pinCandidates(...args: Parameters<typeof threadMedia>) {
  return (await threadMedia(...args)).pins;
}

export async function pinMedia(thread: string, id: string) {
  if (!snowflake(thread) || !snowflake(id))
    throw Error("Invalid pin destination");
  const r = await fetch(
    "https://discord.com/api/v10/channels/" + thread + "/messages/pins/" + id,
    {
      method: "PUT",
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
      },
      redirect: "error",
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    },
  );
  if (!r.ok) throw Error("pin status " + r.status);
}

// Independent of betting and final-score polling. Never persist message text.
export async function syncMedia(db: SupabaseClient, room: SeasonData) {
  const games = titleGames(room).filter((g) => snowflake(g.threadId));
  const cache = getCache();
  for (const game of games) {
    try {
      const guild = await verifyThread(game);
      const app = process.env.DISCORD_APPLICATION_ID!.trim();
      const key = "genesis-media-v2/" + game.threadId;
      // On the first pass for a saved stream, check recent history for an
      // announcement skipped by the old filter. Never replay unrelated pins.
      const saved = await cache.get(key).catch(() => null);
      const [cursor, checked] =
        typeof saved === "string" ? saved.split(":") : [];
      const streamAt = String(game.watch?.stream?.at ?? "");
      const revisit = !!streamAt && checked !== streamAt && snowflake(cursor);
      const base = "/channels/" + game.threadId + "/messages?limit=100";
      const messages: MediaMessage[] = await readDiscord(
        base + (!revisit && snowflake(cursor) ? "&after=" + cursor : ""),
      );
      if (!messages.length) continue;
      const { pins, highlight } = await threadMedia(
        revisit
          ? messages.filter(
              (msg) =>
                snowflake(msg.id) &&
                (BigInt(msg.id) > BigInt(cursor) ||
                  streamAnnouncement(msg, game, app)),
            )
          : messages,
        game,
        app,
        (id) => allowed(db, room, game, guild, id),
      );
      // Re-read after score polling. Do not advance the cursor on a failed rename.
      const updateTitle = async () => {
        if (!highlight) return;
        const latestRoom = (await readWagerRoom(db))?.season_data;
        const live =
          latestRoom &&
          titleGames(latestRoom).find(
            (g) => g.id === game.id && g.threadId === game.threadId,
          );
        if (!latestRoom || !live) throw Error("Matchup changed");
        const result = await syncTitles(latestRoom, live.id, live.threadId);
        if (!result.verified) throw Error("Highlight title pending");
      };
      const candidates = game.status === "voided" || game.ruling ? [] : pins;
      const work = await Promise.allSettled([
        updateTitle(),
        ...candidates.map((msg) => pinMedia(game.threadId, msg.id)),
      ]);
      for (const item of work)
        if (item.status === "rejected") throw item.reason;
      const latest = messages.reduce(
        (a, m) => (snowflake(m.id) && BigInt(m.id) > BigInt(a) ? m.id : a),
        snowflake(cursor) ? cursor : "0",
      );
      if (snowflake(latest))
        await cache.set(key, streamAt ? latest + ":" + streamAt : latest, {
          ttl: 604800,
        });
      if (candidates.length)
        console.info("Genesis PvP media pinned", candidates.length);
    } catch (e) {
      console.warn(
        "Genesis PvP media deferred",
        e instanceof Error && /^pin status \d+$/.test(e.message)
          ? e.message
          : "thread read",
      );
    }
  }
}
