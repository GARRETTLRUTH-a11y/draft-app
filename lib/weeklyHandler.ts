import { config as botConfig } from "./botStore";
import { genesisRoom } from "./genesisRelease";
import { weeklyCards } from "./discordOutbox";
import { gradePreview } from "./previewGrading";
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

    if (scheduled && weeklyPause && bookPause && newsPause && !scope.operations)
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
    let patch = scope.operations?.data;
    if (scheduled && (patch || !bookPause)) {
      try {
        const book = buildBook(room, snapshot, league);
        // The commissioner can pause new bets or announcements without stranding existing tickets.
        if (patch) patch = gradePreview(room, patch, book);
        if (!bookPause && book.fresh) {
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
    // Grades and due reminders share one conditional write.
    const persist = async () => {
      if (!scope.operations || !patch || patch === scope.operations.data)
        return;
      await writeOperations(scope, patch, scope.operations.etag).catch(() =>
        console.log("Genesis preview changed, retrying on next check"),
      );
    };
    if (scheduled && weeklyPause) {
      await persist();
      return reply({
        ok: true,
        weeklyPaused: true,
        paused: !!(bookPause && newsPause),
      });
    }
    const key = weeklyKey(league, id);
    let background: Background | null = null;
    try {
      const saved = (await getCache().get(key)) as Background | null;
      if (saved?.latest?.year === room.seasonYear) background = saved;
    } catch {
      /* Optional history */
    }
    let view;
    try {
      view = buildWeeklyPreview(room, snapshot, league);
    } catch (e) {
      if (scheduled) await persist();
      throw e;
    }
    if (scheduled && patch && view && (id!==genesisRoom||(await botConfig()).options.preview))
      patch = weeklyCards(patch, room, view, Date.parse(checkedAt), !bookPause);
    if (scheduled && view && patch && room.reminders?.length) {
      patch =
        dueReminders(
          patch,
          room.reminders,
          view.details.drafts,
          new Date(checkedAt),
          view.review.week.stage,
        ) ?? patch;
    }
    if (scheduled) await persist();

    if (scheduled) {
      await getCache().set(key, recordCheck(view, checkedAt, background), {
        ttl: 86400 * 4,
      });
      console.log("Genesis scheduled review completed");
      return reply({ ok: true });
    }
    return reply({
      ...view,
      live: scope.live,
      checkedAt,
      background,
      weeklyPause,
    });
  });
}
