import { memberRelease } from "@/lib/genesisRelease";
import { memberReport } from "@/lib/memberReports";
import { getCache } from "@vercel/functions";
import { withPreviewRoom, reply } from "@/lib/previewRoom";
import { getPause } from "@/lib/previewControls";
import { connectDynasty, snapshotFrom } from "@/lib/readDynasty";
import { recruitingFrom } from "@/lib/readRecruiting";
import { buildCenter } from "@/lib/recruiting";
import {
  buildNews,
  editionKey,
  headlines,
  type Edition,
  type NewsFeed,
} from "@/lib/newsroom";

export function GET(request: Request) {
  if (memberRelease()) return memberReport(request, "newsroom");
  return withPreviewRoom(request, false, async (scope) => {
    const { room, league, apiKey, id } = scope;
    const source = await connectDynasty(league, apiKey);
    const [snapshot, raw, previous, pause] = await Promise.all([
      snapshotFrom(source, true),
      recruitingFrom(source).catch(() => null),
      getCache()
        .get(editionKey(league, id, room.seasonYear))
        .catch(() => null) as Promise<Edition | null>,
      getPause(scope, "newsroom").catch(() => null),
    ]);
    const news = buildNews(room, snapshot, league);
    let recruiting: NewsFeed["recruiting"] = null;
    if (raw) {
      try {
        const c = buildCenter(raw, room, league);
        if (c.version === news.version) recruiting = headlines(c);
      } catch {
        /* Rankings are independent of the recruiting feed. */
      }
    }
    return reply({
      ...news,
      recruiting,
      lastCheck: previous?.season === news.season ? previous.checkedAt : null,
      pause,
    } satisfies NewsFeed);
  });
}
