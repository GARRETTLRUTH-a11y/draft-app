import { checkBot } from "@/lib/launchRoster";
import { promptStatus } from "@/lib/rtaPrompt";
import { rehearse } from "@/lib/weekRehearsal";
import { BlobPreconditionFailedError } from "@vercel/blob";
import { reply, withPreviewRoom } from "@/lib/previewRoom";
import { roomConsole, type Input } from "@/lib/roomConsole";
import { readOperations, writeOperations } from "@/lib/roomStore";
import { readSnapshot } from "@/lib/readDynasty";
import { getPause } from "@/lib/previewControls";
import { ReviewError } from "@/lib/dynasty";

function handle(request: Request, write: boolean) {
  return withPreviewRoom(request, false, async (scope) => {
    const { room, league, apiKey } = scope;
    if (!write && new URL(request.url).searchParams.get("prompt") === "1")
      return reply(await promptStatus(scope.id, room, await checkBot()));
    let input: (Input & { revision: string }) | null = null;
    if (write) {
      if (
        request.headers.get("content-type")?.split(";")[0] !==
        "application/json"
      )
        return reply({ error: "Expected JSON." }, 415);
      const body = await request.text();
      if (body.length > 4096)
        return reply({ error: "Request too large." }, 413);
      try {
        input = JSON.parse(body);
      } catch {}
      if (
        !input ||
        typeof input.action !== "string" ||
        typeof input.revision !== "string"
      )
        return reply({ error: "Invalid request." }, 400);
    }
    const [state, board, snapshot, paused] = await Promise.all([
      readOperations(scope).catch(() => null),
      scope.loadDraft(),
      readSnapshot(league, apiKey, true).catch(() => null),
      getPause(scope, "picks").catch(() => -1),
    ]);
    if (!state)
      return reply(
        {
          error:
            "Private preview storage unavailable. Refresh before making changes.",
        },
        503,
      );
    const run = (p: typeof state.data) =>
      roomConsole(room, p, board, snapshot, league);
    const result = run(state.data);
    const payload = (data: typeof result.data) => ({
      ...data,
      paused: !!paused,
      live: scope.live,
    });
    if (!input) return reply(payload(result.data));
    const stale = () =>
      reply(
        {
          error:
            "The room changed. Refresh to review the new week, lines or check-ins.",
        },
        409,
      );
    if (result.data.revision !== input.revision) return stale();
    if (
      (input.action === "pick" ||
        (input.action === "discord" &&
          typeof input.control === "string" &&
          input.control.split(":")[3] === "pick")) &&
      paused
    )
      return reply(
        { error: "Picks are paused. Review commissioner controls." },
        409,
      );
    if (input.action === "advance" && !result.data.staging)
      return reply(
        {
          error:
            "Refresh to use the rollover rehearsal. The current season follows the game schedule.",
        },
        409,
      );
    if (input.action === "rehearse") {
      if (result.data.staging)
        return reply({ error: "Switch to the current roster first." }, 409);
      const roster = await scope.audit(state.data);
      const configured = !!(
        process.env.GENESIS_TEST_DISCORD_PUBLIC_KEY &&
        process.env.GENESIS_TEST_DISCORD_GUILD_ID
      );
      let report = null;
      try {
        if (snapshot) report = rehearse(room, board, snapshot, league);
      } catch {
        /* Allow the roster audit while the feed is unavailable. */
      }
      return reply({ report, roster, configured });
    }
    if (input.action === "quote")
      return reply(
        result.quote(input.away || "", input.home || "", !!input.neutral),
      );
    try {
      const next = result.apply(input);
      const nextData = run(next).data;
      await writeOperations(scope, next, state.etag);
      return reply(payload(nextData));
    } catch (e) {
      if (e instanceof ReviewError) throw e;
      if (e instanceof BlobPreconditionFailedError) return stale();
      return reply(
        { error: "Could not verify this change. Refresh before retrying." },
        503,
      );
    }
  });
}
export function GET(request: Request) {
  return handle(request, false);
}
export function PUT(request: Request) {
  return handle(request, true);
}
