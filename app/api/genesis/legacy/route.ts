import { memberRelease } from "@/lib/genesisRelease";
import { memberReport } from "@/lib/memberReports";
import { BlobPreconditionFailedError } from "@vercel/blob";
import { withPreviewRoom, reply } from "@/lib/previewRoom";
import { connectDynasty, snapshotFrom } from "@/lib/readDynasty";
import { historySource } from "@/lib/historySource";
import { leagueHistory } from "@/lib/leagueHistory";
import { legacyFeed, editRegister } from "@/lib/legacyFeed";
import { readHall, saveHall } from "@/lib/hallStore";
function handler(request: Request, write: boolean) {
  return withPreviewRoom(request, false, async (scope) => {
    const { room, league, apiKey } = scope;
    const stale = () =>
      reply(
        {
          error:
            "Another edit was saved. Refresh and review the latest changes.",
        },
        409,
      );
    let change: unknown;
    if (write) {
      if (
        request.headers.get("content-type")?.split(";")[0] !==
        "application/json"
      )
        return reply({ error: "Expected JSON." }, 415);
      const body = await request.text();
      if (body.length > 4096)
        return reply({ error: "Edit is too large." }, 413);
      try {
        change = JSON.parse(body);
      } catch {
        return reply({ error: "Invalid request." }, 400);
      }
    }
    const state = await readHall(scope).catch(() => null);
    if (write && !state)
      return reply(
        { error: "Private storage unavailable. Retry after refreshing." },
        503,
      );
    if (
      write &&
      change &&
      typeof change === "object" &&
      "revision" in change &&
      change.revision !== state?.data.revision
    )
      return stale();
    const source = await connectDynasty(league, apiKey);
    const snap = await snapshotFrom(source, true);
    const records = await historySource(source, snap.schedule, snap.standings);
    const history = leagueHistory(room, snap, records, league);
    const feed = legacyFeed(
      room,
      history,
      records,
      snap.members.data,
      state?.data ?? null,
    );
    if (!write || !state) return reply(feed);
    const next = editRegister(state.data, feed, change);
    if (!next)
      return reply(
        { error: "Check the coach, class year or trophy and try again." },
        400,
      );
    try {
      const saved = await saveHall(scope, next, state.etag);
      return reply(
        legacyFeed(room, history, records, snap.members.data, saved),
      );
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError) return stale();
      return reply(
        { error: "Could not confirm the edit. Refresh before trying again." },
        503,
      );
    }
  });
}
export const GET = (request: Request) =>
  memberRelease() ? memberReport(request, "legacy") : handler(request, false);
export const PUT = (request: Request) => handler(request, true);
