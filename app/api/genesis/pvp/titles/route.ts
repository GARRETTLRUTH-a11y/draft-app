import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import { adminDB } from "@/lib/genesisStore";
import { setPlan, titleBoard, titleGames } from "@/lib/pvpTitles";
import { syncTitles } from "@/lib/pvpTitleSync";
import { readWagerRoom, replace } from "@/lib/wagerStore";
import type { SeasonData } from "@/lib/season";

const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function handle(req: Request) {
  try {
    const owner = weeklyRelease() && (await memberAccess(req));
    if (
      !owner ||
      !owner.owner ||
      owner.id !== genesisRoom ||
      !("season_data" in owner.data)
    )
      return reply({ error: "Commissioner access required." }, 403);
    const room = owner.data.season_data as SeasonData,
      version = owner.data.updated_at;
    if (req.method === "GET")
      return reply({ board: titleBoard(room, version) });
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
      return reply({}, 415);
    const input = await req.json().catch(() => null);
    if (
      !input ||
      input.version !== version ||
      !titleGames(room).some((g) => g.id === input.id)
    )
      return reply(
        { error: "The week changed. Refresh before updating the title." },
        409,
      );
    const db = adminDB();
    if (input.plan !== "retry" && input.plan !== "normal")
      return reply({ error: "Use PvP Status & Rulings to confirm a decision and void bets." },400);
    if (input.plan !== "retry") {
      const next = setPlan(room, input.id, input.plan);
      if (!next)
        return reply({ error: "Only active matchups can be changed." }, 400);
      if (
        !(await replace(db, { season_data: room, updated_at: version }, next))
      )
        return reply({ error: "Refresh the list. The matchup changed." }, 409);
    }
    const latest = await readWagerRoom(db);
    if (!latest) throw Error();
    const result = await syncTitles(latest.season_data, input.id).catch(
      () => null,
    );
    return reply({
      board: titleBoard(latest.season_data, latest.updated_at),
      notice: result?.verified
        ? "Discord title verified."
        : "Discord update pending. Check thread permissions and retry.",
    });
  } catch {
    return reply(
      { error: "Could not verify the matchup. Refresh before retrying." },
      503,
    );
  }
}
export const GET = handle;
export const PUT = handle;
