import { after } from "next/server";
import { refreshBoard, gameState } from "@/lib/readyNotice";
import { deadline } from "@/lib/rtaActions";
import { audit } from "@/lib/opsJournal";
import { createClient } from "@supabase/supabase-js";
import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import { readWagerRoom, replace } from "@/lib/wagerStore";
import { weeklyBundle } from "@/lib/memberWeek";
import { readSnapshot } from "@/lib/readDynasty";
import { sendDiscordMessage } from "@/lib/discordSend";
import { applyRta, RtaError, type RtaInput } from "@/lib/rtaActions";
import { rtaPost } from "@/lib/rtaPosts";
import type { SeasonData } from "@/lib/season";

const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const conflict = () =>
  reply(
    {
      error:
        "The week or board changed. Review the refreshed status before trying again.",
    },
    409,
  );
export async function POST(req: Request) {
  try {
    const access = await memberAccess(req);
    const input: RtaInput = await req.json().catch(() => null);
    if (
      !weeklyRelease() ||
      !access ||
      access.id !== genesisRoom ||
      !("season_data" in access.data) ||
      !access.data.season_data ||
      (!access.owner && input?.action !== "request")
    )
      return reply({ error: "Sign in with the correct Genesis account." }, 403);
    const room = access.data.season_data as SeasonData;
    const version = access.data.updated_at;
    if (
      !version ||
      !input ||
      input.stage !== room.currentWeek ||
      input.year !== room.seasonYear ||
      (input.action !== "request" && input.version !== version)
    )
      return conflict();
    const { next, request } = applyRta(room, input, access);
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    let ready: number[] | undefined;
    let syncTime = 0;
    if (input.action === "status") {
      const league = Number(process.env.GENESIS_LEAGUE_ID);
      try {
        const snapshot = await readSnapshot(
          league,
          process.env.DYNASTY_API_KEY!.trim(),
          true,
        );
        const week = weeklyBundle(room, snapshot, league);
        if (week?.stage === room.currentWeek && week.year === room.seasonYear) {
          ready = week.gameReady;
          syncTime = Date.parse(week.syncedAt);
        }
      } catch {
        /* Require explicit consent before falling back to website check-ins. */
      }
      if (!ready && input.roomOnly !== true)
        return reply(
          {
            error:
              "Game sync unavailable. Post a clearly labeled RTA-only update?",
            fallback: true,
          },
          422,
        );
      if ((await readWagerRoom(db))?.updated_at !== version) return conflict();
    }
    const post = rtaPost(next || room, input.action, request, ready);
    if (
      next &&
      !(await replace(db, { season_data: room, updated_at: version }, next))
    )
      return conflict();
    const board = input.action === "change" || input.action === "status";
    const sent = board
      ? {
          ok: ["posted", "already"].includes(
            await refreshBoard(db, next || room, {
              create: true,
              game: ready ? gameState(room, ready, syncTime) : undefined,
              roomOnly: input.action === "status" && !ready,
            }),
          ),
        }
      : await sendDiscordMessage(post).catch(() => ({ ok: false }));
    if (next && !board)
      after(async () => {
        await refreshBoard(db, next);
      });
    await audit(
      next || room,
      "RTA · " +
        input.action +
        (request
          ? " · " +
            (room.players.find((p) => p.id === request.playerId)?.team ||
              "coach")
          : "") +
        (["change", "grant", "repost"].includes(input.action)
          ? " · " + deadline(next || room)
          : "") +
        (!sent.ok ? " · Discord unconfirmed" : ""),
      !sent.ok,
    );
    if (!sent.ok && !next)
      return reply(
        { error: "Discord delivery could not be confirmed. Try again." },
        502,
      );
    return reply({
      saved: !!next,
      posted: sent.ok,
      summary: board
        ? "RTA board · " + deadline(next || room)
        : (post.embeds[0]?.title ?? "Next advance · " + deadline(next || room)),
      roomOnly: input.action === "status" && !ready,
    });
  } catch (e) {
    return e instanceof RtaError
      ? reply({ error: e.message }, 400)
      : reply(
          { error: "Could not confirm the update. Refresh before retrying." },
          503,
        );
  }
}
