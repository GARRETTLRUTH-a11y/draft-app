import { getCache } from "@vercel/functions";
import { buildBook, bookKey } from "./bookSnapshot";
import { announcements } from "./sportsbook";
import { readSnapshot } from "./readDynasty";
import { buildWeeklyPreview } from "./weeklyPreview";
import { recordCheck, type Background } from "./weeklyHistory";
import { withPreviewRoom, reply } from "./previewRoom";
import { getPause, weeklyKey } from "./previewControls";

export async function weeklyHandler(request: Request, scheduled: boolean) {
  return withPreviewRoom(request, scheduled, async (scope) => {
    const { room, league, apiKey, id } = scope;
    const [weeklyPause, bookPause] = await Promise.all([
      getPause(scope, "weekly").catch(() => {
        if (scheduled) throw Error("Weekly status unavailable");
        return null;
      }),
      scheduled ? getPause(scope, "sportsbook") : Promise.resolve(0),
    ]);
    if (scheduled && weeklyPause && bookPause)
      return reply({ ok: true, paused: true });
    const checkedAt = new Date().toISOString();
    const snapshot = await readSnapshot(league, apiKey);
    // Both checks use the same read, but pausing one must leave the other operational.
    if (scheduled && !bookPause) {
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
    }
    if (scheduled && weeklyPause)
      return reply({ ok: true, weeklyPaused: true });
    const view = buildWeeklyPreview(room, snapshot, league);
    const key = weeklyKey(league, id);
    let background: Background | null = null;
    try {
      const saved = (await getCache().get(key)) as Background | null;
      if (saved?.latest?.year === room.seasonYear) background = saved;
    } catch {
      /* Optional history */
    }
    if (scheduled) {
      await getCache().set(key, recordCheck(view, checkedAt, background), {
        ttl: 86400 * 4,
      });
      console.log("Genesis scheduled review completed");
      return reply({ ok: true });
    }
    return reply({ ...view, checkedAt, background, weeklyPause });
  });
}
