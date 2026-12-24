import { genesisRoom, weeklyRelease } from "./genesisRelease";
import { adminDB, append, latest } from "./genesisStore";
import { matchesWarOwner } from "./warOwner";
import { readWar } from "./readWar";
import { connectDynasty } from "./readDynasty";
import { assess, actionPlan, type SnapshotPlan } from "./warIntel";
import { blankNotes, type Notes } from "./warRoom";
import type { SeasonData } from "./season";
import { threeStars, type WeeklyThree } from "./threeStars";

export function privatePath(league: number, owner: string, year: number) {
  return ["war-room", genesisRoom, league, owner, year].join("/");
}
// Reports are siblings of the numbered note log, never part of the shared season.
export const reportPath = (path: string, week: number) =>
  path + "-plans/" + week;
import { updateLog, recordClass, freshmen } from "./scoutLog";
import { evaluate } from "./scoutModel";
import type { WarData } from "./warRoom";
export const threePath = (path: string, week: number) =>
  reportPath(path, week) + "-three-v1";
export async function syncClass(
  db: ReturnType<typeof adminDB>,
  league: number,
  owner: string,
  d: WarData,
  rows = assess(d),
) {
  if (d.stale) return;
  const path = (year: number) => privatePath(league, owner, year);
  const sc = evaluate(rows, d);
  d.archive = await recordClass(db, path(d.year), (old) =>
    updateLog(old, sc, d),
  );
  if (d.freshmen?.length)
    await recordClass(db, path(d.year - 1), (old) => freshmen(old, d.freshmen));
}
export async function generateWarWeek() {
  if (!weeklyRelease()) return;
  const db = adminDB();
  const { data: row, error } = await db
    .from("seasons")
    .select("season_data,user_id")
    .eq("id", genesisRoom)
    .single();
  if (
    error ||
    !row?.season_data ||
    !row.user_id ||
    !(await matchesWarOwner(db, row.user_id))
  )
    return;
  const room = row.season_data as SeasonData;
  const league = Number(process.env.GENESIS_LEAGUE_ID);
  const path = privatePath(league, row.user_id, room.seasonYear);
  const plans = reportPath(path, room.currentWeek);
  // The saved shortlist doubles as the completion marker. Legacy reports
  // lacking a shortlist get one on the next run without replacing the plan.
  const marker = threePath(path, room.currentWeek);
  const existing = (await latest<WeeklyThree>(db, marker)).value;
  if (
    existing?.year === room.seasonYear &&
    existing.week === room.currentWeek &&
    Array.isArray(existing.picks)
  )
    return { saved: true, recommendations: existing.picks.length };
  const planned = (await latest<SnapshotPlan>(db, plans)).value;
  const saved = await latest<Notes>(db, path);
  const data = await readWar(
    await connectDynasty(league, process.env.DYNASTY_API_KEY!.trim()),
    room,
    saved.value ?? blankNotes(),
    saved.version,
  );
  if (data.stale) return;
  const rated = assess(data);
  await syncClass(db, league, row.user_id, data, rated);
  if (!planned && rated.length) {
    const plan: SnapshotPlan = {
      period: data.period,
      label: data.label,
      at: new Date().toISOString(),
      actions: actionPlan(rated),
    };
    await append(db, plans, 0, plan);
    const stored = (await latest<SnapshotPlan>(db, plans)).value;
    if (stored?.period !== data.period || !Array.isArray(stored.actions))
      throw Error("Private report delayed");
  }
  const report = threeStars(evaluate(rated, data), data);
  // Never freeze an incomplete user list or a missing depth chart as a
  // low-competition week. The dashboard can still show a provisional list.
  if (
    !report ||
    !rated.length ||
    !data.intel?.users.length ||
    !data.intel.depth.length
  )
    return { saved: false };
  await append(db, marker, 0, report);
  const savedReport = (await latest<WeeklyThree>(db, marker)).value;
  if (savedReport?.period !== data.period || !Array.isArray(savedReport.picks))
    throw Error("Private shortlist delayed");
  return {
    saved: true,
    week: data.label,
    rows: rated.length,
    recommendations: savedReport.picks.length,
    actions: planned?.actions.length ?? actionPlan(rated).length,
    userTeams: data.intel?.users.length,
    signals: {
      pace: rated.filter((r) => r.pace !== null).length,
      prior: rated.filter((r) => r.prior !== undefined).length,
      nil: rated.filter((r) => r.value).length,
      grades: rated.filter((r) => r.pitch).length,
      depth: data.intel?.depth.length,
    },
    warnings: data.intel?.warnings,
  };
}
export async function retryWarWeek() {
  try {
    await generateWarWeek();
  } catch {
    console.warn("Private weekly report deferred");
  }
}
