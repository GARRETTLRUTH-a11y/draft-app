type Channel = { id: string; name: string; type: number; guild_id: string };
type Message = {
  id: string;
  channel_id: string;
  type: number;
  content: string;
  timestamp: string;
  edited_timestamp?: string;
  pinned?: boolean;
  embeds?: {
    type: string;
    title?: string;
    description?: string;
    fields?: { name: string; value: string }[];
    image?: { url: string };
  }[];
  attachments?: { filename: string; url: string; content_type?: string }[];
};
const valid = (s: string) => /^\d{15,21}$/.test(s);
export function rulesChannel(channels: Channel[], guild: string) {
  const options = channels.filter(
    (c) => [0, 5].includes(c.type) && c.guild_id === guild && valid(c.id),
  );
  const normalized = (c: Channel) =>
    c.name
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  const exact = options.filter((c) => normalized(c) === "rules");
  const matches = exact.length
    ? exact
    : options.filter((c) =>
        [
          "leaguerules",
          "genesisrules",
          "rulesandregulations",
          "dynastyrules",
          "rulebook",
          "leaguerulebook",
          "genesisrulebook",
          "rulesandsettings",
          "rulesinfo",
          "rulesandinfo",
          "cfbrules",
          "genesisdynastyrules",
        ].includes(normalized(c)),
      );
  if (matches.length !== 1) {
    const candidates = options
      .map(normalized)
      .filter((n) => n.includes("rule"))
      .slice(0, 6);
    throw Error("No unique rules channel (" + candidates.join(", ") + ")");
  }
  return matches[0];
}
export async function readRules(env = process.env, request = fetch) {
  const parent = env.DISCORD_CHANNEL_ID?.trim() || "";
  const token = env.DISCORD_BOT_TOKEN?.trim();
  if (!valid(parent) || !token) throw Error("Discord configuration");
  async function get(path: string) {
    for (let attempt = 0; ; attempt++) {
      const r = await request("https://discord.com/api/v10" + path, {
        headers: { Authorization: "Bot " + token },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(6500),
      });
      if (attempt === 0 && (r.status === 429 || r.status >= 500)) {
        const wait = Number(r.headers.get("retry-after") || 1);
        if (wait >= 0 && wait <= 3) {
          await new Promise((resolve) =>
            setTimeout(resolve, wait * 1000 + 150),
          );
          continue;
        }
      }
      if (!r.ok)
        throw Error(
          "Discord " +
            r.status +
            (path.includes("messages")
              ? " reading messages"
              : path.includes("guilds")
                ? " listing channels"
                : " reading server"),
        );
      return r.json();
    }
  }
  const guild = (await get("/channels/" + parent)).guild_id;
  if (!valid(guild)) throw Error("Missing guild");
  const channel = rulesChannel(
    await get("/guilds/" + guild + "/channels"),
    guild,
  );
  const url = "https://discord.com/channels/" + guild + "/" + channel.id;
  const messages: Message[] = [];
  let more = false;
  for (let i = 0; i < 5; i++) {
    const page: Message[] = await get(
      "/channels/" +
        channel.id +
        "/messages?limit=100" +
        (i ? "&before=" + messages.at(-1)!.id : ""),
    );
    if (
      !Array.isArray(page) ||
      page.some((m) => m.channel_id !== channel.id || !valid(m.id))
    )
      throw Error("Unexpected rules response");
    messages.push(...page);
    more = page.length === 100;
    if (!more) break;
  }
  const posts = messages
    .reverse()
    .filter((m) => [0, 19].includes(m.type))
    .map((m) => {
      const rich = (m.embeds || []).filter((e) => e.type === "rich");
      const text = [
        m.content,
        ...rich.flatMap((e) => [
          e.title,
          e.description,
          ...(e.fields || []).flatMap((f) => [f.name, f.value]),
        ]),
      ]
        .filter(Boolean)
        .join("\n\n")
        .replace(/<a?:(\w+):\d+>/g, ":$1:");
      const files = (m.attachments || [])
        .filter((a) =>
          /^https:\/\/(cdn|media)\.discord(app\.com|app\.net)\/attachments\//.test(
            a.url,
          ),
        )
        .map((a) => ({
          name: a.filename,
          transcript: "",
          url: a.url,
          image: /^image\/(png|jpeg|webp|gif)$/.test(a.content_type || ""),
        }));
      return {
        id: m.id,
        text,
        files,
        url: url + "/" + m.id,
        pinned: !!m.pinned,
        updated: m.edited_timestamp || m.timestamp,
        embeddedImage: rich.some((e) => e.image),
      };
    })
    .filter((p) => p.text || p.files.length || p.embeddedImage);
  if (!posts.length) throw Error("No readable rules");
  return { url, posts, more };
}
export type RulesFeed = Awaited<ReturnType<typeof readRules>>;

export type RuleArchive = {
  savedAt: string;
  book: RulesFeed;
  transcripts: Record<string, string>;
};
export function attachText(
  source: RulesFeed,
  transcripts: Record<string, string>,
): RulesFeed {
  return {
    ...source,
    posts: source.posts.map((p) => ({
      ...p,
      files: p.files.map((f) => ({
        ...f,
        transcript: transcripts[new URL(f.url).pathname] || f.transcript,
      })),
    })),
  };
}
// Expiring CDN links are only for the live view. Saved files point back to
// the original Discord message so members can still check the wording.
export function archiveRules(
  source: RulesFeed,
  transcripts: Record<string, string>,
): RuleArchive {
  const feed = attachText(source, transcripts);
  return {
    savedAt: new Date().toISOString(),
    transcripts,
    book: {
      ...feed,
      posts: feed.posts.map((p) => ({
        ...p,
        files: p.files.map((f) => ({ ...f, url: p.url })),
      })),
    },
  };
}
