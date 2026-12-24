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
  return { weekly, link, recent, rankings, messages };
}
export async function inspectWeekly() {
  const { weekly, link, recent, rankings, messages } = await weeklyChannels();
  const [posts, examples] = await Promise.all([
    recent(),
    rankings.length === 1 ? messages(rankings[0].id).catch(() => []) : [],
  ]);
  return {
    url: link + weekly,
    previous: posts
      .slice(0, 12)
      .map((m) => ({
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
