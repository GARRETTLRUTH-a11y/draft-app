import { dueReminders } from "./roomReminders";
import { writeOperations } from "./roomStore";
import { saveArchive } from "./rankArchive";
import { buildNews, editionKey, type Edition } from "./newsroom";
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
    const [weeklyPause, bookPause, newsPause] = await Promise.all([
      getPause(scope, "weekly").catch(() => {
        if (scheduled) throw Error("Weekly status unavailable");
        return null;
      }),
      scheduled ? getPause(scope, "sportsbook") : Promise.resolve(0),
      scheduled
        ? getPause(scope, "newsroom").catch(() => -1)
        : Promise.resolve(0),
    ]);
    if (scheduled && weeklyPause && bookPause && newsPause)
      return reply({ ok: true, paused: true });
    const checkedAt = new Date().toISOString();
    const snapshot = await readSnapshot(
      league,
      apiKey,
      scheduled && !newsPause,
    );
    if (scheduled && !newsPause) {
      try {
        const news = buildNews(room, snapshot, league);
        if (news.fresh) {
          const { season, week, version, checkedAt, stories } = news;
          await saveArchive(scope, snapshot, news)
            .then((state) => console.log("Genesis ranking archive", state))
            .catch(() => console.log("Genesis ranking archive unavailable"));
          await getCache().set(
            editionKey(league, id, season),
            { season, week, version, checkedAt, stories } satisfies Edition,
            { ttl: 86400 * 7 },
          );
          console.log("Genesis newsroom drafts refreshed", stories.length);
        }
      } catch {
        console.log("Genesis newsroom unavailable");
      }
    }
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
      if (scope.operations && room.reminders?.length) {
        const { data, etag } = scope.operations;
        const next = dueReminders(
          data,
          room.reminders,
          view.details.drafts,
          new Date(checkedAt),
        );
        if (next)
          await writeOperations(scope, next, etag).catch(() =>
            console.log("Genesis preview reminder deferred"),
          );
      }
      await getCache().set(key, recordCheck(view, checkedAt, background), {
        ttl: 86400 * 4,
      });
      console.log("Genesis scheduled review completed");
      return reply({ ok: true });
    }
    return reply({ ...view, checkedAt, background, weeklyPause });
  });
}
