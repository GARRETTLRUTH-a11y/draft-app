import { config as botConfig } from "./botStore";
import { genesisRoom } from "./genesisRelease";
import { recruitingCards } from "./discordOutbox";
import { readOperations, writeOperations } from "./roomStore";
import { getPause, recruitingKey } from "./previewControls";
import { getCache } from "@vercel/functions";
import { reply, withPreviewRoom } from "./previewRoom";
import { recruitingFeeds } from "./readRecruiting";
import { buildCenter, updatePoll, type Poll } from "./recruiting";

export function recruitingHandler(request: Request, scheduled: boolean) {
  return withPreviewRoom(request, scheduled, async (scope) => {
    const { room, league, apiKey, id } = scope;
    const cacheKey = recruitingKey(league, id, room.seasonYear);
    const alertPause = await getPause(scope, "recruiting").catch(() => {
      if (scheduled) throw Error("Recruiting status unavailable");
      return null;
    });
    if (scheduled && alertPause) return reply({ ok: true, paused: true });
    const raw = await recruitingFeeds(league, apiKey);
    const view = buildCenter(raw, room, league);
    let poll: Poll | null = null;
    try {
      poll = ((await getCache().get(cacheKey)) as Poll | null) ?? null;
    } catch {
      if (scheduled) throw new Error("Polling state unavailable");
    }
    if (scheduled) {
      if (!view.fresh) {
        console.log("Genesis recruiting paused for stale data");
        return reply({ ok: true, paused: true });
      }
      const next = updatePoll(view, poll);
      // Commit the unsent cards before moving the feed cursor. Re-read on
      // contention with a coach or the weekly job and merge only unseen alerts.
      let state = scope.operations;
      if (state && (id!==genesisRoom||(await botConfig()).options.recruiting))
        for (let attempt = 0; attempt < 3; attempt++) {
          const after = recruitingCards(state.data, poll, next);
          if (after === state.data) break;
          try {
            await writeOperations(scope, after, state.etag);
            break;
          } catch (e) {
            if (attempt === 2) throw e;
            state = await readOperations(scope);
          }
        }
      await getCache().set(cacheKey, next, { ttl: 604800 });
      console.log(
        "Genesis recruiting preview checked",
        poll ? "refresh" : "baseline",
        next.alerts.length,
      );
      return reply({ ok: true });
    }
    // The browser never needs the deduplication index.
    return reply({
      ...view,
      alertPause,
      poll: poll ? { ...poll, seen: undefined } : null,
    });
  });
}
