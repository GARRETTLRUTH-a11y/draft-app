import { getPause } from "@/lib/previewControls";
import { getCache } from "@vercel/functions";
import { withPreviewRoom, reply } from "@/lib/previewRoom";
import { readSnapshot } from "@/lib/readDynasty";
import { buildBook, bookKey } from "@/lib/bookSnapshot";
import type { Drafts } from "@/lib/sportsbook";
export function GET(request: Request) {
  return withPreviewRoom(request, false, async (scope) => {
    const { room, league, apiKey, id } = scope;
    const [picksPause, draftPause] = await Promise.all([
      getPause(scope, "picks"),
      getPause(scope, "sportsbook"),
    ]);
    const book = buildBook(room, await readSnapshot(league, apiKey), league);
    let automatic: Drafts | null = null;
    try {
      automatic =
        ((await getCache().get(
          bookKey(league, id, book.season),
        )) as Drafts | null) ?? null;
    } catch {
      /* Drafts can be rebuilt from the current snapshot. */
    }
    return reply({ ...book, automatic, picksPause, draftPause });
  });
}
