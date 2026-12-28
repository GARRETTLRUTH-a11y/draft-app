import { gameDayChat } from "./galleryDaily";
import { latest, append } from "./genesisStore";
import { gameArt } from "./gameArt";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { memberRelease } from "./genesisRelease";
import { adminDB } from "./genesisStore";
import { PVP_PARENT_CHANNEL_ID } from "./discordPvpThreads";
import {
  privateImages,
  photoKey,
  readGallery,
  writeGallery,
} from "./galleryStore";
import { validId, tags, type Gallery } from "./imageGallery";

type Channel = { id: string; guild_id?: string; name: string; type: number };
type FileRef = {
  id: string;
  url: string;
  size: number;
  content_type?: string;
  filename: string;
};
type Message = {
  type?: number;
  webhook_id?: string;
  id: string;
  channel_id: string;
  author: { bot?: boolean; global_name?: string; username: string };
  content?: string;
  timestamp: string;
  attachments?: FileRef[];
};
const normalize = (s: string) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
export function imageChannel(channels: Channel[], guild: string) {
  if (!validId(guild) || guild === "1584385921405554800") return;
  const matches = channels.filter(
    (c) =>
      validId(c.id) &&
      (!c.guild_id || c.guild_id === guild) &&
      [0, 5].includes(c.type) &&
      /^(?:genesis|cfb)?chatgpt(?:images?|imaging|gallery|pictures?|pics?|photos?|memes?|art|graphics?|creations?)$/.test(
        normalize(c.name),
      ),
  );
  return matches.length === 1 ? matches[0] : undefined;
}
const max = 25_000_000;
export function isPhoto(a: FileRef) {
  return (
    /^image\/(jpeg|png|webp|gif|avif)$/i.test(a.content_type || "") ||
    /\.(png|jpe?g|gif|webp|avif)$/i.test(a.filename || "")
  );
}
export function validPhoto(a: FileRef, channel: string) {
  if (
    !validId(a.id) ||
    !validId(channel) ||
    !a.size ||
    a.size > max ||
    !isPhoto(a)
  )
    return false;
  try {
    const u = new URL(a.url);
    return (
      u.origin === "https://cdn.discordapp.com" &&
      !u.username &&
      !u.password &&
      u.pathname.startsWith("/attachments/" + channel + "/" + a.id + "/")
    );
  } catch {
    return false;
  }
}
type Store = Awaited<ReturnType<typeof privateImages>>;
async function put(store: Store, key: string, bytes: Buffer) {
  const { error } = await store.upload(key, bytes, {
    contentType: "image/webp",
    upsert: false,
  });
  if (error && !["409", "Duplicate"].includes(String(error.statusCode)))
    throw Error("Copy failed");
}
async function copy(
  store: Store,
  g: Gallery,
  m: Message,
  a: FileRef,
  day = false,
) {
  const response = await fetch(a.url, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok || Number(response.headers.get("content-length")) > max)
    throw Error("Discord attachment unavailable");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > max || !bytes.length) throw Error("Attachment limit");
  const id = createHash("sha256").update(bytes).digest("hex");
  if (g.photos.some((p) => p.id === id)) return;
  const image = sharp(bytes, { limitInputPixels: 48_000_000 });
  const meta = await image.metadata();
  if (!["jpeg", "png", "webp", "gif", "heif"].includes(meta.format || ""))
    throw Error("Unsupported attachment");
  const evidence = day ? await gameArt(bytes, a.filename) : undefined;
  if (day && !evidence) return;
  const { data, info } = await image
    .rotate()
    .resize(3200, 3200, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 93 })
    .toBuffer({ resolveWithObject: true });
  const tile = await sharp(data)
    .resize(600, 960, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 81 })
    .toBuffer();
  await Promise.all([
    put(store, photoKey(id, true), data),
    put(store, photoKey(id), tile),
  ]);
  const caption = (m.content || "")
    .replace(/<@!?\d+>/g, "@coach")
    .replace(/<a?:(\w+):\d+>/g, ":$1:")
    .replace(/https?:\/\/\S+/gi, "")
    .trim()
    .slice(0, 2000);
  const author = (m.author.global_name || m.author.username || "Genesis").slice(
    0,
    72,
  );
  g.photos.push({
    id,
    author,
    caption: day ? "From #gameday-chat" : caption,
    date: m.timestamp,
    message: m.id,
    width: info.width,
    height: info.height,
    ...tags(day ? "" : caption),
    ...(day
      ? {
          category: "Game day",
          originChannel: m.channel_id,
          sourceBatch: "gameday-live" as const,
          evidence,
        }
      : {}),
    status: g.auto ? "published" : "pending",
  });
}
export function batch(rows: Message[], channel: string, ascending: boolean) {
  if (rows.some((m) => m.channel_id !== channel || !validId(m.id)))
    throw Error("Unexpected Discord channel");
  return [...rows].sort(
    (a, b) => (ascending ? 1 : -1) * (BigInt(a.id) > BigInt(b.id) ? 1 : -1),
  );
}
export async function syncGallery(maxFiles = 30, budget = 38000) {
  if (!memberRelease()) return;
  const deadline = Date.now() + budget;
  const db = adminDB();
  async function read<T>(path: string): Promise<T> {
    const r = await fetch("https://discord.com/api/v10/" + path, {
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
      },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(6500),
    });
    if (!r.ok) throw Error("Discord " + r.status);
    return r.json();
  }
  const { value, version } = await readGallery(db);
  const parent = await read<Channel>("channels/" + PVP_PARENT_CHANNEL_ID);
  const guild = parent.guild_id;
  if (
    !guild ||
    !validId(guild) ||
    parent.id !== PVP_PARENT_CHANNEL_ID ||
    guild === "1584385921405554800"
  )
    throw Error("Unexpected server");
  const channels = await read<Channel[]>("guilds/" + guild + "/channels");
  const channel = imageChannel(channels, guild);
  if (!channel) {
    const related = channels.filter((c) =>
      /chatgpt|aipic|aiart|aiimag|imag(in|e)|memes/.test(normalize(c.name)),
    );
    console.warn(
      "Genesis gallery channel check",
      JSON.stringify(
        related.map((c) => [normalize(c.name).slice(0, 42), c.type]),
      ),
    );
    return;
  }
  if (value && (value.guild !== guild || value.channel !== channel.id))
    throw Error("Gallery source changed");
  const g: Gallery = value || {
    guild,
    channel: channel.id,
    name: channel.name,
    auto: false,
    complete: false,
    photos: [],
    seen: [],
    skipped: 0,
    failed: {},
  };
  const store = await privateImages(db);
  const start = JSON.stringify(g);
  const seen = new Set(g.seen);
  const base = "channels/" + channel.id + "/messages";
  let attempted = 0;
  const allowed = () => attempted < maxFiles && Date.now() < deadline;
  const ingest = async (m: Message) => {
    let failed = false;
    for (const a of m.attachments || []) {
      if (!isPhoto(a) || seen.has(a.id)) continue;
      if (!validPhoto(a, channel.id)) {
        g.skipped++;
        seen.add(a.id);
        continue;
      }
      if (!allowed()) return false;
      attempted++;
      try {
        await copy(store, g, m, a);
        seen.add(a.id);
      } catch {
        failed = true;
      }
    }
    if (failed) g.failed[m.id] = (g.failed[m.id] || 0) + 1;
    else delete g.failed[m.id];
    return true;
  };
  // Re-fetch the message so a retry uses a fresh Discord CDN signature.
  for (const id of Object.keys(g.failed)
    .filter((id) => g.failed[id] < 5)
    .slice(0, 3)) {
    if (!allowed()) break;
    const message = await read<Message>(base + "/" + id).catch(() => null);
    if (message?.id === id && message.channel_id === channel.id)
      await ingest(message);
    else g.failed[id]++;
  }
  // Catch new posts first, then walk backward until the original channel start.
  // Advance only after every attachment of a message is accounted for.
  const page = async (forward: boolean) => {
    const cursor = forward ? g.newest : g.oldest;
    const url =
      base +
      "?limit=100" +
      (cursor ? (forward ? "&after=" : "&before=") + cursor : "");
    const messages = batch(await read<Message[]>(url), channel.id, forward);
    for (const m of messages) {
      if (!allowed() || !(await ingest(m))) return false;
      if (forward || !g.newest) g.newest = m.id;
      if (!forward) g.oldest = m.id;
    }
    if (!forward && messages.length < 100) g.complete = true;
    return messages.length === 100;
  };
  if (g.newest && allowed()) await page(true);
  for (let i = 0; i < 5 && allowed() && !g.complete; i++)
    if (!(await page(false))) break;
  if (!g.newest && g.complete) g.complete = false;
  g.seen = [...seen];
  let checkpoint: (() => Promise<boolean>) | undefined;
  let gameDay = "deferred";
  const day = gameDayChat(guild, channels);
  if (day && allowed()) {
    try {
      const key = "media/game-day-live/" + guild;
      const last = await latest<DayCursor>(db, key);
      const previous = last.value || {
        channel: day.id,
        after: dayStart,
        done: [],
        tries: 0,
      };
      if (
        previous.channel !== day.id ||
        g.photos.some(
          (p) => p.sourceBatch && p.originChannel && p.originChannel !== day.id,
        )
      )
        throw Error("Unexpected game day channel");
      const next = structuredClone(previous);
      const beforeCount = g.photos.length;
      let count = 0;
      for (let pageNo = 0; pageNo < 4 && allowed(); pageNo++) {
        const rows = await read<Message[]>(
          "channels/" + day.id + "/messages?limit=100&after=" + next.after,
        );
        count += rows.length;
        const complete = await scanDay(
          next,
          rows,
          allowed,
          async (m, a) => {
            attempted++;
            await copy(store, g, m, a, true);
          },
          () => {
            g.skipped++;
          },
        );
        if (!complete || rows.length < 100) break;
      }
      gameDay = JSON.stringify({
        checked: count,
        added: g.photos.length - beforeCount,
        retry: next.tries,
      });
      if (!last.value || JSON.stringify(previous) !== JSON.stringify(next))
        checkpoint = () => append(db, key, last.version, next);
    } catch {
      console.warn("Genesis game-day image scan deferred");
    }
  }
  if (!value || start !== JSON.stringify(g)) {
    if (!(await writeGallery(db, version, g)))
      throw Error("Concurrent gallery update");
  }
  // Commit the source checkpoint only after the shared gallery write succeeds.
  if (checkpoint && !(await checkpoint()))
    throw Error("Game day checkpoint conflict");
  return {
    gameDay,
    images: g.photos.length,
    complete: g.complete,
    failures: Object.keys(g.failed).length,
    skipped: g.skipped,
    published: g.photos.filter((p) => p.status === "published").length,
  };
}
export async function retryGallery() {
  try {
    const status = await syncGallery();
    if (status) console.info("Genesis image archive", JSON.stringify(status));
  } catch {
    console.warn("Genesis image archive sync deferred");
  }
}

// Start at the launch of the one-time archive scan, including the transition gap.
const dayStart = (
  (BigInt(Date.parse("2026-12-27T23:38:29Z")) - BigInt(1420070400000)) <<
  BigInt(22)
).toString();
type DayCursor = {
  channel: string;
  after: string;
  done: string[];
  tries: number;
  current?: string;
};
export async function scanDay(
  state: DayCursor,
  rows: Message[],
  allowed: () => boolean,
  processPhoto: (m: Message, a: FileRef) => Promise<void>,
  skipped: () => void,
) {
  for (const m of batch(rows, state.channel, true)) {
    if (BigInt(m.id) <= BigInt(state.after)) continue;
    if (state.current !== m.id) {
      state.done = [];
      state.tries = 0;
      state.current = m.id;
    }
    if (!m.author.bot && !m.webhook_id && [0, 19].includes(m.type ?? 0)) {
      for (const a of m.attachments || []) {
        if (
          !isPhoto(a) ||
          state.done.includes(a.id) ||
          /^SPOILER_/i.test(a.filename)
        )
          continue;
        if (!validPhoto(a, state.channel)) {
          skipped();
          state.done.push(a.id);
          continue;
        }
        if (!allowed()) return false;
        try {
          await processPhoto(m, a);
        } catch {
          if (++state.tries < 5) return false;
          skipped();
        }
        state.tries = 0;
        state.done.push(a.id);
      }
    }
    state.after = m.id;
    state.done = [];
    state.tries = 0;
    delete state.current;
  }
  return true;
}
