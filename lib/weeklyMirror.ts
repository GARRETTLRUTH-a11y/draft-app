import { photos } from "./newsImages";
import { editionPosts, type EditionPost } from "./editionMatch";
import { stripIndex } from "./weekIndex";
import { discoverWeekChannels } from "./discordWeekChannels";
import { leagueServer } from "./leagueGuild";
import { readDiscord } from "./pvpStream";
import { roleSchool, type Role } from "./teamRoles";
export type PublishedWeek = {
  season?: number; week?: number;
  url: string;
  parts: { text: string; image?: string }[];
  schools: Record<string, { name: string; color: string }>;
};

export function publishedWeek(
  messages: EditionPost[],
  roles: Role[],
  guild: string,
  channel: string,
  app: string,
  season: number,
  week: number,
): PublishedWeek | null {
  // Reactions and pins prevent deletion but don't change the published text.
  const posts = editionPosts(
    messages.map((m) => ({
      ...m,
      edited_timestamp: null,
      reactions: [],
      thread: undefined,
      pinned: false,
    })),
    app,
    channel,
    season,
    week,
  );
  if (!posts.length || !posts[0].content.includes("**Jump to**")) return null;
  const schools: PublishedWeek["schools"] = {};
  const parts = posts.map(({ id, content }, i) => {
    const m = messages.find((m) => m.id === id);
    const file = m?.attachments?.[0] as { url?: string } | undefined;
    const image = file?.url?.startsWith(
      "https://cdn.discordapp.com/attachments/" + channel + "/",
    )
      ? file.url
      : undefined;
    const text = i
      ? content
      : stripIndex(content).replace(/\*\*Jump to\*\*$/, "");
    for (const [, key] of text.matchAll(/<@&(\d+)>/g)) {
      const role = roles.find((r) => r.id === key);
      const name = role && roleSchool(role.name);
      if (role && name)
        schools[key] = {
          name,
          color:
            "#" +
            (role.colors?.primary_color ?? role.color ?? 0)
              .toString(16)
              .padStart(6, "0"),
        };
    }
    return { text, image };
  });
  return {
    season,week,
    url:
      "https://discord.com/channels/" +
      guild +
      "/" +
      channel +
      "/" +
      posts[0].id,
    parts,
    schools,
  };
}
export async function readPublishedWeek(season: number, week: number) {
  const guild = await leagueServer(),
    app = process.env.DISCORD_APPLICATION_ID?.trim();
  if (!guild || !app) return null;
  const { weekly } = await discoverWeekChannels(
    guild,
    process.env.DISCORD_BOT_TOKEN!.trim(),
  );
  if (!weekly || weekly === process.env.DISCORD_CHANNEL_ID?.trim()) return null;
  const [messages, roles] = await Promise.all([
    readDiscord("/channels/" + weekly + "/messages?limit=100"),
    readDiscord("/guilds/" + guild + "/roles"),
  ]);
  const issue = publishedWeek(
    messages,
    roles,
    guild,
    weekly,
    app,
    season,
    week,
  );
  if (issue && !issue.parts.some((p) => p.image)) {
    const posts = editionPosts(
      (messages as EditionPost[]).map((m) => ({
        ...m,
        edited_timestamp: null,
        reactions: [],
        thread: undefined,
        pinned: false,
      })),
      app,
      weekly,
      season,
      week,
    );
    const images = await photos(
      weekly,
      posts.map((m) => m.content),
    ).catch(() => null);
    if (images)
      issue.parts.forEach((p, i) => {
        p.image = images[i];
      });
  }
  return issue;
}
