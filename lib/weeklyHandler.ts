import { getCache } from "@vercel/functions";
import { buildBook, bookKey } from "./bookSnapshot";
import { announcements } from "./sportsbook";
import { readSnapshot } from "@/lib/readDynasty";
import { buildWeeklyPreview } from "@/lib/weeklyPreview";
import { recordCheck, type Background } from "@/lib/weeklyHistory";

import { withPreviewRoom, reply } from "./previewRoom";
export async function weeklyHandler(request: Request, scheduled: boolean) {
  return withPreviewRoom(
    request,
    scheduled,
    async ({ room, league, apiKey, id }) => {
      const cacheKey = "genesis-preview-v2-" + league + "-" + id;
      const checkedAt = new Date().toISOString();
      const snapshot = await readSnapshot(league, apiKey);
      const view = buildWeeklyPreview(room, snapshot, league);
      let background: Background | null = null;
      try {
        const saved = (await getCache().get(cacheKey)) as Background | null;
        if (saved?.latest?.checkedAt) background = saved;
      } catch {
        /* Cache is optional for foreground checks. */
      }
      if (scheduled) {
        // Keep aggregate changes for the active preview across deployments. Never cache coach data or messages.
        await getCache().set(
          cacheKey,
          recordCheck(view, checkedAt, background),
          {
            ttl: 86400 * 4,
          },
        );
        try {
          const book = buildBook(room, snapshot, league);
          if (book.fresh) {
            const drafts = announcements(book);
            await getCache().set(bookKey(league, id, book.season), drafts, {
              ttl: 86400 * 4,
            });
            console.log(
              "Genesis sportsbook drafts refreshed",
              drafts.messages.length,
            );
          }
        } catch {
          console.log("Genesis sportsbook drafts paused");
        }
        console.log("Genesis scheduled review completed");
        return reply({ ok: true });
      }
      return reply({ ...view, checkedAt, background });
    },
  );
}
