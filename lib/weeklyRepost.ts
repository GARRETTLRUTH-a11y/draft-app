import { checkBot } from "./launchRoster";
import { weekChannels } from "./discordWeekChannels";
import { ReviewError } from "./dynasty";

type Channel = { guild_id: string; id: string; type: number; name: string };
type Message = {
  id: string;
  channel_id: string;
  author: { id: string; bot?: boolean };
  content: string;
  embeds?: {
    title?: string;
    description?: string;
    fields?: { name: string; value: string }[];
  }[];
  attachments?: unknown[];
  pinned?: boolean;
  type: number;
  webhook_id?: string;
  edited_timestamp?: string | null;
  reactions?: { count: number }[];
};
async function discord<T>(path: string, method = "GET"): Promise<T> {
  const r = await fetch("https://discord.com/api/v10" + path, {
    method,
    headers: { Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim() },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok)
    throw new ReviewError(
      "Discord could not verify the weekly channel (" + r.status + ").",
    );
  return r.status === 204 ? (undefined as T) : r.json();
}
const preview = (m: Message) =>
  [
    m.content,
    ...(m.embeds ?? []).flatMap((e) => [
      e.title,
      e.description,
      ...(e.fields ?? []).flatMap((f) => [f.name, f.value]),
    ]),
  ]
    .filter(Boolean)
    .join("\n");
export async function weeklyChannels() {
  const bot = await checkBot();
  if (!bot?.guildId) throw new ReviewError("Unable to verify the Genesis bot.");
  const guild = bot.guildId,
    app = process.env.DISCORD_APPLICATION_ID!.trim();
  const channels = (
    await discord<Channel[]>("/guilds/" + guild + "/channels")
  ).map((c) => ({ ...c, guild_id: c.guild_id ?? guild }));
  const { weekly } = weekChannels(guild, channels);
  if (!weekly || weekly === process.env.DISCORD_CHANNEL_ID?.trim())
    throw new ReviewError("Check the weekly preview destination.");
  const rankings = channels.filter(
    (c) =>
      c.guild_id === guild &&
      [0, 5].includes(c.type) &&
      c.name.toLowerCase().replace(/[^a-z]/g, "") === "weeklyrankings",
  );
  const messages = async (id: string) =>
    (await discord<Message[]>("/channels/" + id + "/messages?limit=50")).filter(
      (m) => m.channel_id === id,
    );
  const own = (m: Message) =>
    m.author.id === app && m.author.bot && !m.webhook_id;
  const recent = async () => (await messages(weekly)).filter(own);
  const link = "https://discord.com/channels/" + guild + "/";
  return { weekly, link, recent, rankings, messages, roleFormatter: bot.weeklyRoles };
}
export async function inspectWeekly() {
  const { weekly, link, recent, rankings, messages } = await weeklyChannels();
  const [posts, examples] = await Promise.all([
    recent(),
    rankings.length === 1 ? messages(rankings[0].id).catch(() => []) : [],
  ]);
  return {
    url: link + weekly,
    previous: posts.slice(0, 12).map((m) => ({
      id: m.id,
      title: preview(m).split("\n")[0],
      size: m.content.length,
      reactions: m.reactions?.reduce((n, r) => n + r.count, 0) ?? 0,
    })),
    guide: examples
      .map(preview)
      .filter((t) => t.length > 80)
      .slice(0, 8)
      .reverse(),
    guideUrl: rankings.length === 1 ? link + rankings[0].id : null,
  };
}

import { createHash } from "node:crypto";
import { editionPosts } from "./editionMatch";
import { adminDB, prepareVault, append, latest } from "./genesisStore";
import { sendWeeklyText } from "./discordSend";
import { connectDynasty, snapshotFrom } from "./readDynasty";
import { buildNews } from "./newsroom";
import { readWeeklyAwards } from "./weeklyAwards";
import { recruitingFrom } from "./readRecruiting";
import { buildCenter } from "./recruiting";
import { cached } from "./memberReports";
import { sportsCenterEdition } from "./sportsCenterCard";
import { weeklyEdition } from "./weeklyEdition";
import { weeklyText } from "./weeklyText";
import type { SeasonData } from "./season";
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export async function replaceWeekly(room: SeasonData, revision?: string) {
  const league = Number(process.env.GENESIS_LEAGUE_ID);
  const [source, { weekly, link, recent, roleFormatter }] = await Promise.all([
    connectDynasty(league, process.env.DYNASTY_API_KEY!.trim()),
    weeklyChannels(),
  ]);
  const [snap, posts, center] = await Promise.all([
    snapshotFrom(source, true),
    recent(),
    recruitingFrom({ ...source, calendar: () => source.calendar(true) }).then(
      (raw) => buildCenter(raw, room, league),
    ),
  ]);
  const news = buildNews(room, snap, league);
  const { season, week } = news;
  if (
    !news.fresh ||
    season !== room.seasonYear ||
    week < 1 ||
    week + 1 !== room.currentWeek ||
    !center.fresh ||
    center.version !== news.version ||
    center.season !== season
  )
    throw new ReviewError(
      "Verify the current week and refresh the Dynasty feed.",
    );
  const eligible = (ms: Message[]) =>
    editionPosts(
      ms,
      process.env.DISCORD_APPLICATION_ID!.trim(),
      weekly,
      season,
      week,
    );
  const old = eligible(posts);
  if (!old.length)
    throw new ReviewError(
      "No single unedited preview and recap pair without reactions was found for Week " +
        week +
        ". Check the channel first.",
    );
  const awards = await readWeeklyAwards(
    source,
    snap,
    room,
    league,
    center,
    week - 1,
    cached,
  );
  const edition = sportsCenterEdition(news, awards, center);
  if (!edition) throw new ReviewError("No verified recap available.");
  const tags = roleFormatter?.(room);
  const parts = weeklyText(
    "Week " + week,
    season,
    weeklyEdition(news, center, null, true, true),
    edition.card,
    tags?.mention,
  );
  if (
    parts.length > 40 ||
    parts.length + old.length > 50 ||
    parts.some((t) => !t.trim() || t.length > 2000)
  )
    throw new ReviewError("Check the preview length.");
  const digest = hash([weekly, old, parts]);
  const url = link + weekly;
  const unchanged = hash(parts) === hash(old.map((m) => m.content));
  const review = {
    url,
    old: tags ? old.map(m => ({ ...m, content: tags.display(m.content) })) : old,
    parts: tags ? parts.map(tags.display) : parts,
    week,
    season,
    revision: digest,
    unchanged,
    boxes: awards.gameStars?.filter((g) => g.flow?.length).length ?? 0,
  };
  if (revision === undefined) return review;
  if (unchanged || digest !== revision)
    throw new ReviewError(
      "The preview is unchanged or the feed changed. Review again.",
    );
  // A unique private archive is also the reservation for this batch. Concurrent
  // submissions cannot both send. Verify the backup before touching Discord.
  const db = adminDB(),
    path = "weekly-editions/" + weekly + "/" + old[0].id;
  await prepareVault(db);
  if (!(await append(db, path, 0, { weekly, old, parts })))
    throw new ReviewError(
      "Already reserved or backup failed. Verify the channel before retrying.",
    );
  const backup = await latest<{
    weekly: string;
    old: typeof old;
    parts: string[];
  }>(db, path);
  if (hash(backup.value) !== hash({ weekly, old, parts }))
    throw new ReviewError(
      "Could not verify the original backup. No posts changed.",
    );
  for (const [i, part] of parts.entries()) {
    const sent = await sendWeeklyText(
      weekly,
      part,
      hash([digest, i]).slice(0, 24),
      true,
    );
    if (!sent.ok)
      throw new ReviewError(
        "Check delivery of part " + (i + 1) + ". The originals were kept.",
      );
  }
  const originals = new Set(old.map((p) => p.id));
  const live = await recent();
  const fresh = live
    .filter((m) => BigInt(m.id) > BigInt(old.at(-1)!.id))
    .reverse();
  if (
    hash(fresh.map((m) => m.content)) !== hash(parts) ||
    hash(eligible(live.filter((m) => originals.has(m.id)))) !== hash(old)
  )
    throw new ReviewError(
      "Could not verify the replacement or originals. The originals were kept.",
    );
  for (const m of old)
    await discord("/channels/" + weekly + "/messages/" + m.id, "DELETE");
  const final = await recent();
  if (
    final.some((m) => originals.has(m.id)) ||
    !fresh.every((m) =>
      final.some((f) => f.id === m.id && f.content === m.content),
    )
  )
    throw new ReviewError("Verify the final messages in Discord.");
  return {
    ...review,
    receipt: {
      url: url + "/" + fresh[0].id,
      posted: fresh.length,
      removed: old.length,
    },
  };
}
