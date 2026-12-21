import index from "@/lib/rule-index.json";
import { memberAccess } from "@/lib/memberAccess";
import { readRules, type RulesFeed } from "@/lib/leagueRules";
import type { SeasonData } from "@/lib/season";
const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
let cache: { until: number; feed: RulesFeed } | undefined;
let pending: Promise<RulesFeed> | undefined;
export async function GET(request: Request) {
  try {
    const access = await memberAccess(request);
    if (!access || !("season_data" in access.data) || !access.data.season_data)
      return reply({ error: "Sign in to Genesis." }, 401);
    const room = access.data.season_data as SeasonData;
    if (
      !access.owner &&
      !room.players.some((p) => p.team && p.name === access.playerName)
    )
      return reply(
        { error: "Claim your current team to view league rules." },
        403,
      );
    if (cache && cache.until > Date.now()) return reply(cache.feed);
    pending ??= readRules().finally(() => {
      pending = undefined;
    });
    const source = await pending;
    const feed = {
      ...source,
      posts: source.posts.map((p) => ({
        ...p,
        files: p.files.map((f) => ({
          ...f,
          transcript:
            (index as Record<string, string>)[new URL(f.url).pathname] || "",
        })),
      })),
    };
    cache = { feed, until: Date.now() + 30000 };
    return reply(feed);
  } catch {
    return reply(
      {
        error:
          "Could not read #rules. Retry or check the bot’s View Channel and Read Message History permissions.",
      },
      503,
    );
  }
}
