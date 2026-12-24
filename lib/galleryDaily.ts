import { genesisRoom } from "./genesisRelease";
import { adminDB, append, latest } from "./genesisStore";
import { photoKey, privateImages, readGallery } from "./galleryStore";
import { validId, type Photo } from "./imageGallery";
import { PVP_PARENT_CHANNEL_ID } from "./discordPvpThreads";
import { leagueOrigin } from "./leagueShare";
import type { SupabaseClient } from "@supabase/supabase-js";

const zone = "America/New_York";
const parts = new Intl.DateTimeFormat("en-US", {
  timeZone: zone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const longDate = new Intl.DateTimeFormat("en-US", {
  timeZone: zone,
  month: "long",
  day: "numeric",
  year: "numeric",
});
export function eastern(at: Date) {
  const p = Object.fromEntries(
    parts.formatToParts(at).map((x) => [x.type, x.value]),
  );
  return {
    day: p.year + "-" + p.month + "-" + p.day,
    due: p.hour === "17" && Number(p.minute) < 16,
  };
}
type Channel = { id: string; name: string; guild_id?: string; type: number };
export function gameDayChat(guild: string, channels: Channel[]) {
  if (!validId(guild) || guild === "1584385921405554800") return;
  const matches = channels.filter(
    (c) =>
      c.type === 0 &&
      validId(c.id) &&
      (!c.guild_id || c.guild_id === guild) &&
      c.name
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "") === "gamedaychat",
  );
  return matches.length === 1 ? matches[0] : undefined;
}
type History = Record<string, string>;
type Ledger = {
  day: string;
  status: "sending" | "sent" | "rejected";
  photo: string;
  recent: History;
  channel: string;
  message?: string;
};
export function pickMemory(photos: Photo[], day: string, recent: History = {}) {
  const eligible = photos
    .filter(
      (p) => p.status === "published" && Number.isFinite(Date.parse(p.date)),
    )
    .map((photo) => ({ photo, original: eastern(new Date(photo.date)).day }))
    .filter((p) => p.original < day);
  const pool = eligible.filter((p) => p.original.slice(5) === day.slice(5));
  if (!pool.length) return;
  // Hash IDs have a stable, non-chronological order. Exhaust unused photos
  // before revisiting the least recently shown one.
  pool.sort(
    (a, b) =>
      (recent[a.photo.id] || "").localeCompare(recent[b.photo.id] || "") ||
      a.photo.id.localeCompare(b.photo.id),
  );
  return pool[0];
}
type Memory = NonNullable<ReturnType<typeof pickMemory>>;
const footer = (day: string) => "Genesis Dynasty · ChatGPT Imaging · " + day;
export function memoryPayload(choice: Memory, day: string) {
  const { photo: p } = choice;
  const date = longDate.format(new Date(p.date));
  const caption = p.caption
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/([\\*`_|~<>[\]])/g, "\\$1")
    .trim()
    .slice(0, 450);
  return {
    nonce: "genesis-photo-" + day,
    enforce_nonce: true,
    allowed_mentions: { parse: [] },
    attachments: [{ id: 0, filename: "genesis.webp" }],
    embeds: [
      {
        title: "📸 On This Day · " + date,
        url: leagueOrigin + "/history/images?image=" + p.id,
        color: 0xebc568,
        author: { name: p.author.slice(0, 80) || "Genesis" },
        description: caption || undefined,
        image: { url: "attachment://genesis.webp" },
        footer: { text: footer(day) },
      },
    ],
  };
}
const api = "https://discord.com/api/v10/";
async function discord(path: string, body?: FormData) {
  return fetch(api + path, {
    method: body ? "POST" : "GET",
    body,
    headers: { Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim() },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(body ? 15000 : 5000),
  });
}
async function read<T>(path: string): Promise<T> {
  const res = await discord(path);
  if (!res.ok) throw Error("Discord lookup failed");
  return res.json();
}
async function destination(guild: string) {
  const parent = await read<Channel>("channels/" + PVP_PARENT_CHANNEL_ID);
  if (
    parent.id !== PVP_PARENT_CHANNEL_ID ||
    parent.guild_id !== guild ||
    !validId(guild) ||
    guild === "1584385921405554800"
  )
    throw Error("Server mismatch");
  const channels = await read<Channel[]>("guilds/" + guild + "/channels");
  const target = gameDayChat(guild, channels);
  if (!target) throw Error("Game Day Chat unavailable");
  return target;
}
async function imageFile(db: SupabaseClient, id: string) {
  const store = await privateImages(db);
  for (const full of [true, false]) {
    const { data } = await store.download(photoKey(id, full));
    if (data && data.size > 0 && data.size <= 8_000_000) return data;
  }
  throw Error("Private image unavailable");
}
export function nextMatch(photos: Photo[], from: string) {
  const year = Number(from.slice(0, 4));
  let first: string | undefined;
  for (const p of photos) {
    if (p.status !== "published" || !Number.isFinite(Date.parse(p.date)))
      continue;
    const original = eastern(new Date(p.date)).day;
    for (
      let y = Math.max(year, Number(original.slice(0, 4)) + 1);
      y <= year + 8;
      y++
    ) {
      const candidate = y + original.slice(4);
      if (
        candidate < from ||
        new Date(candidate + "T12:00:00Z").toISOString().slice(0, 10) !==
          candidate
      )
        continue;
      if (!first || candidate < first) first = candidate;
      break;
    }
  }
  return first;
}
// Deployment checks are strictly read-only. They never invoke the sender.
export async function checkDailyGallery(db: SupabaseClient, at = new Date()) {
  const { value: g } = await readGallery(db);
  if (!g) return { ready: false };
  const target = await destination(g.guild);
  const today = eastern(at).day;
  const next = nextMatch(g.photos, today);
  const pick = next && pickMemory(g.photos, next);
  if (pick) await imageFile(db, pick.photo.id);
  return {
    target: target.name,
    ready: !!pick,
    next,
    matchesToday: next === today,
  };
}
const historyKey = "media/" + genesisRoom + "/daily-images-v1";
// Resolve the same featured image before and after the send. Never return
// an ID from the delivery history if that image is no longer published.
export async function galleryToday(
  db: SupabaseClient,
  photos: Photo[],
  at = new Date(),
) {
  const { day } = eastern(at);
  if (!pickMemory(photos, day)) return;
  const last = (await latest<Ledger>(db, historyKey)).value;
  if (last?.day === day && last.status !== "rejected") {
    return pickMemory(
      photos.filter((p) => p.id === last.photo),
      day,
    )?.photo.id;
  }
  return pickMemory(photos, day, last?.recent)?.photo.id;
}
type Reply = {
  id: string;
  channel_id: string;
  author?: { id: string };
  embeds?: { footer?: { text?: string } }[];
};
export async function dailyGallery(at = new Date()) {
  const { day, due } = eastern(at);
  if (!due) return "outside-window";
  const db = adminDB();
  const { value: last, version } = await latest<Ledger>(db, historyKey);
  if (last && last.day > day) return "outside-window";
  if (last?.day === day && last.status === "sent") return "already-sent";
  const { value: g } = await readGallery(db);
  if (!g) return "no-archive";
  const recent = last?.recent || {};
  const choice = pickMemory(g.photos, day, recent);
  if (!choice && !(last?.day === day && last.status === "sending"))
    return "no-anniversary";
  const channel = await destination(g.guild);
  const path = "channels/" + channel.id + "/messages";
  if (last?.day === day && last.channel !== channel.id)
    throw Error("Daily destination changed");
  // A lost reply could mean Discord already delivered the message. Reconcile
  // it instead of blindly resending after Discord's nonce window.
  if (last?.day === day && last.status === "sending") {
    const posts = await read<Reply[]>(path + "?limit=100");
    const found = posts.find(
      (m) =>
        m.channel_id === channel.id &&
        m.author?.id === process.env.DISCORD_APPLICATION_ID?.trim() &&
        m.embeds?.some((e) => e.footer?.text === footer(day)),
    );
    if (!found) throw Error("Delivery unconfirmed");
    if (
      !(await append(db, historyKey, version, {
        ...last,
        status: "sent",
        message: found.id,
      }))
    )
      throw Error("Receipt pending");
    return "reconciled";
  }
  if (!choice) return "no-anniversary";
  const form = new FormData();
  form.append("payload_json", JSON.stringify(memoryPayload(choice, day)));
  form.append("files[0]", await imageFile(db, choice.photo.id), "genesis.webp");
  // Recheck visibility after preparing the attachment, before claiming the day.
  const fresh = (await readGallery(db)).value;
  if (
    !fresh ||
    fresh.guild !== g.guild ||
    !fresh.photos.some(
      (p) =>
        p.id === choice.photo.id &&
        p.status === "published" &&
        p.date === choice.photo.date &&
        p.caption === choice.photo.caption,
    )
  )
    return "changed";
  const claim: Ledger = {
    day,
    channel: channel.id,
    status: "sending",
    photo: choice.photo.id,
    recent: { ...recent, [choice.photo.id]: day },
  };
  // Create-only storage allows just one overlapping run to send.
  if (!(await append(db, historyKey, version, claim))) return "claimed";
  const res = await discord(path, form);
  if (!res.ok) {
    if (res.status >= 400 && res.status < 500 && res.status !== 408)
      await append(db, historyKey, version + 1, {
        ...claim,
        recent,
        status: "rejected",
      });
    throw Error("Image delivery deferred");
  }
  const message: Reply = await res.json();
  if (!validId(message.id) || message.channel_id !== channel.id)
    throw Error("Unconfirmed message");
  if (
    !(await append(db, historyKey, version + 1, {
      ...claim,
      status: "sent",
      message: message.id,
    }))
  )
    throw Error("Receipt pending");
  return "anniversary";
}
