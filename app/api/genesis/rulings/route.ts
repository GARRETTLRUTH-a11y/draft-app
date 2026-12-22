import { audit } from "@/lib/opsJournal";
import { createClient } from "@supabase/supabase-js";
import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import type { SeasonData } from "@/lib/season";
import { rulingBoard } from "@/lib/rulings";
import { ruleGame, InvalidRuling } from "@/lib/ruleGame";
import { readWagerRoom, replace } from "@/lib/wagerStore";
import {
  syncGenesisStarterButtons,
  syncGenesisPickSummary,
  syncGenesisLeaderboard,
} from "@/lib/genesisPicks";
import { verifyThread } from "@/lib/pvpStream";

const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function handle(request: Request, write: boolean) {
  try {
    const access = await memberAccess(request);
    if (
      !access?.owner ||
      access.id !== genesisRoom ||
      !weeklyRelease() ||
      !("season_data" in access.data) ||
      !access.data.season_data
    )
      return reply({ error: "Commissioner access required." }, 403);
    const room = access.data.season_data as SeasonData;
    const version = access.data.updated_at;
    if (!write) return reply(rulingBoard(room, version));
    const input = await request.json().catch(() => null);
    const conflict = () =>
      reply(
        {
          error:
            "The league changed. Refresh and review the saved game before confirming.",
        },
        409,
      );
    if (!version || input?.version !== version) return conflict();
    const next = ruleGame(room, input);
    const game = next.genesisPicks!.matchups.find((m) => m.id === input.id)!;
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    if (!(await replace(db, { season_data: room, updated_at: version }, next)))
      return conflict();
    let warning = "";
    try {
      await verifyThread(game);
      const [buttons, summary] = await Promise.all([
        syncGenesisStarterButtons(genesisRoom, game),
        syncGenesisPickSummary(game, { createIfMissing: false }),
      ]);
      if (!buttons.ok || summary.warning)
        warning = "Check the Discord thread for the latest status.";
      if (
        game.status === "settled" &&
        room.genesisPicks?.matchups.find((m) => m.id === game.id)?.status !==
          "settled"
      ) {
        const board = await syncGenesisLeaderboard(next);
        if (board.warning) warning = "Discord leaderboard update pending.";
      }
    } catch {
      warning = "Discord update could not be verified.";
    }
    await audit(
      next,
      game.awayTeam +
        " at " +
        game.homeTeam +
        " · ruling " +
        game.ruling?.kind +
        (warning ? " · " + warning : ""),
      !!warning,
    );
    const row = await readWagerRoom(db).catch(() => null);
    return reply({
      board: row ? rulingBoard(row.season_data, row.updated_at) : null,
      warning,
    });
  } catch (e) {
    if (e instanceof InvalidRuling) return reply({ error: e.message }, 400);
    return reply(
      { error: "Could not verify the ruling. Refresh before trying again." },
      503,
    );
  }
}
export const GET = (r: Request) => handle(r, false);
export const PUT = (r: Request) => handle(r, true);
