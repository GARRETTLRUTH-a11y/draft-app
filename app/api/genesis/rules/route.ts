import index from "@/lib/rule-index.json";
import { memberAccess } from "@/lib/memberAccess";
import {
  attachText,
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
type Edition = RulesFeed & { savedAt?: string };
let cache: { until: number; feed: Edition } | undefined;
let pending: Promise<Edition> | undefined;
let last: Edition | undefined = archive.book && {
  ...archive.book,
  savedAt: archive.savedAt,
};

async function refresh(): Promise<Edition> {
  try {
    const source = await readRules();
    const feed = attachText(
      source,
      source.url === archive.book?.url ? (archive.transcripts ?? {}) : {},
    );
    if (!chapters(feed).length && last) throw Error("Empty rules");
    last = { ...feed, savedAt: new Date().toISOString() };
    cache = { feed, until: Date.now() + 60000 };
    return feed;
  } catch {
    if (!last) throw Error("Rules unavailable");
    cache = { feed: last, until: Date.now() + 15000 };
    return last;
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
