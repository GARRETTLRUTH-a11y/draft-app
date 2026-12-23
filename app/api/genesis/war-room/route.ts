import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import { matchesWarOwner } from "@/lib/warOwner";
import { adminDB, append, latest } from "@/lib/genesisStore";
import { connectDynasty } from "@/lib/readDynasty";
import {
  blankNotes,
  changeNotes,
  nationalBoard,
  type Notes,
  type WarData,
} from "@/lib/warRoom";
import type { SeasonData } from "@/lib/season";

const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", Vary: "Authorization" },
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
      return reply({ error: "Room owner access required." }, 403);
    const { seasonYear: year, currentWeek: week } = access.data
      .season_data as SeasonData;
    const leagueId = Number(process.env.GENESIS_LEAGUE_ID);
    const path = ["war-room", genesisRoom, leagueId, access.userId, year].join(
      "/",
    );
    const db = adminDB();
    if (!(await matchesWarOwner(db, access.userId)))
      return reply({ error: "Room owner access required." }, 403);
    const saved = await latest<Notes>(db, path);
    const notes = saved.value ?? blankNotes();
    if (write) {
      const conflict = () =>
        reply(
          { error: "Your board changed. Refresh before making another edit." },
          409,
        );
      if (
        request.headers.get("content-type")?.split(";")[0] !==
        "application/json"
      )
        return reply({}, 415);
      const body = await request.json().catch(() => null);
      if (
        !body ||
        body.year !== year ||
        body.week !== week ||
        body.revision !== saved.version
      )
        return conflict();
      const updated = changeNotes(notes, body.edit, week);
      if (!updated) return reply({ error: "Invalid board change." }, 400);
      if (!(await append(db, path, saved.version, updated))) return conflict();
      return reply({ notes: updated, revision: saved.version + 1 });
    }
    const source = await connectDynasty(
      leagueId,
      process.env.DYNASTY_API_KEY!.trim(),
    );
    const [board, cal] = await Promise.all([
      source.api.listRecruits({
        type: "recruits",
        committed: false,
        stars: "4,5",
      }),
      source.calendar(false),
    ]);
    const rows = nationalBoard(source.league, board, year);
    const current = cal.league.data.current_period!;
    return reply({
      year,
      week,
      rows,
      notes,
      revision: saved.version,
      period: board.period.id,
      label: cal.label(board.period.season_text),
      current: current.season_text,
      stale: current.id !== board.period.id,
    } satisfies WarData);
  } catch {
    return reply(
      {
        error: write
          ? "Could not verify the save. Refresh to check your board."
          : "Cannot verify the recruiting snapshot or private storage. Try refreshing.",
      },
      503,
    );
  }
}
export const GET = (request: Request) => handle(request, false);
export const PUT = (request: Request) => handle(request, true);
