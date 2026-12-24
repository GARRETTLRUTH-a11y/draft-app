import { readWar } from "@/lib/readWar";
import type { WeeklyThree } from "@/lib/threeStars";
import { privatePath, reportPath, threePath, syncClass } from "@/lib/warWeekly";
import type { SnapshotPlan } from "@/lib/warIntel";
import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import { matchesWarOwner } from "@/lib/warOwner";
import { adminDB, append, latest } from "@/lib/genesisStore";
import { connectDynasty } from "@/lib/readDynasty";
import { blankNotes, changeNotes, type Notes } from "@/lib/warRoom";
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
    const room = access.data.season_data as SeasonData;
    const { seasonYear: year, currentWeek: week } = room;
    const leagueId = Number(process.env.GENESIS_LEAGUE_ID);
    const path = privatePath(leagueId, access.userId, year);
    const db = adminDB();
    if (!(await matchesWarOwner(db, access.userId)))
      return reply({ error: "Room owner access required." }, 403);
    const archive = new URL(request.url).searchParams.get("class");
    if (!write && archive !== null) {
      const season = Number(archive);
      if (!Number.isInteger(season) || season < 2026 || season > year)
        return reply({}, 400);
      const log = await latest(
        db,
        privatePath(leagueId, access.userId, season) + "-scouting",
      );
      return reply({ archive: log.value || {} });
    }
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
    const [data, savedPlan, shortlist] = await Promise.all([
      readWar(source, room, notes, saved.version),
      latest<SnapshotPlan>(db, reportPath(path, week)).catch(() => null),
      latest<WeeklyThree>(db, threePath(path, week)).catch(() => null),
    ]);
    const list = shortlist?.value;
    if (
      !data.stale &&
      list?.period === data.period &&
      list.year === year &&
      list.week === week &&
      Array.isArray(list.picks)
    )
      data.threeSnapshot = list;
    if (savedPlan?.value?.period === data.period && !data.stale)
      data.snapshot = savedPlan.value;
    await syncClass(db, leagueId, access.userId, data).catch(() =>
      data.intel?.warnings.push("History sync delayed"),
    );
    return reply(data);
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
