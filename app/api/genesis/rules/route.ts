import { getCache } from "@vercel/functions";
import index from "@/lib/rule-index.json";
import { memberAccess } from "@/lib/memberAccess";
import {
  attachText,
  archiveRules,
  historicalRules,
  readRules,
  type RulesFeed,
  type RuleArchive,
} from "@/lib/leagueRules";
import type { SeasonData } from "@/lib/season";
import { chapters } from "@/lib/rulebook";

const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const archive: Partial<RuleArchive> = index;
type Edition = RulesFeed & { savedAt?: string; historical?: string };
let cache: { until: number; feed: Edition } | undefined;
let pending: Promise<Edition> | undefined;
let last: Edition | undefined = archive.book && {
  ...archive.book,
  savedAt: archive.savedAt,
};

const key = [
  "genesis-rules-v1",
  process.env.GENESIS_ROOM_ID,
  process.env.DISCORD_CHANNEL_ID,
  process.env.GENESIS_RULES_CHANNEL_ID,
].join("/");
async function savedEdition() {
  try {
    const prior = (await getCache().get(key)) as RuleArchive | undefined;
    if (
      prior?.savedAt &&
      (!last?.savedAt || prior.savedAt > last.savedAt) &&
      chapters(prior.book).length
    ) {
      last = { ...prior.book, savedAt: prior.savedAt };
    }
  } catch {
    /* Use the copy packaged at build when cache is unavailable. */
  }
  return last ?? historicalRules(process.env.GENESIS_ARCHIVED_RULES);
}

async function refresh(): Promise<Edition> {
  try {
    const source = await readRules();
    const feed = attachText(
      source,
      source.url === archive.book?.url ? (archive.transcripts ?? {}) : {},
    );
    if (!chapters(feed).length) return (await savedEdition()) ?? feed;
    const saved = archiveRules(feed, {});
    last = { ...saved.book, savedAt: saved.savedAt };
    try {
      await getCache().set(key, saved, { ttl: 86400 * 30 });
    } catch {
      /* Live reads work even if cache writes are unavailable. */
    }
    cache = { feed, until: Date.now() + 60000 };
    return feed;
  } catch {
    const feed = await savedEdition();
    if (!feed) throw Error("Rules unavailable");
    cache = { feed, until: Date.now() + 15000 };
    return feed;
  }
}

export async function GET(request: Request) {
  // Only fall back after authorization. A failed membership check must never
  // reveal the saved book.
  try {
    const access = await memberAccess(request);
    if (!access || !("season_data" in access.data) || !access.data.season_data)
      return reply({ error: "Sign in to Genesis." }, 401);
    const room = access.data.season_data as SeasonData;
    if (
      !access.owner &&
      !room.players.some(
        (p) =>
          p.team &&
          p.name.trim().toLowerCase() ===
            access.playerName?.trim().toLowerCase(),
      )
    )
      return reply(
        { error: "Claim your current team to view league rules." },
        403,
      );
  } catch {
    return reply(
      { error: "Unable to verify Genesis membership. Try again." },
      503,
    );
  }
  if (cache && cache.until > Date.now()) return reply(cache.feed);
  try {
    pending ??= refresh().finally(() => {
      pending = undefined;
    });
    return reply(await pending);
  } catch {
    return reply(
      {
        error:
          "Discord #rules is unavailable. Check the bot’s channel access and try again.",
      },
      503,
    );
  }
}
