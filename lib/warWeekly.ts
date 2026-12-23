import { genesisRoom, weeklyRelease } from "./genesisRelease";
import { adminDB, append, latest } from "./genesisStore";
import { matchesWarOwner } from "./warOwner";
import { readWar } from "./readWar";
import { connectDynasty } from "./readDynasty";
import { assess, actionPlan, type SnapshotPlan } from "./warIntel";
import { blankNotes, type Notes } from "./warRoom";
import { formatWeekLabel, type SeasonData } from "./season";
import { weekNumber } from "./dynasty";

export function privatePath(league: number, owner: string, year: number) {
  return ["war-room", genesisRoom, league, owner, year].join("/");
}
// Reports are siblings of the numbered note log, never part of the shared season.
export const reportPath = (path: string, week: number) =>
  path + "-plans/" + week;
import { updateLog, recordClass, freshmen } from "./scoutLog";
import { evaluate } from "./scoutModel";
import type { WarData } from "./warRoom";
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
  const planned = (await latest<SnapshotPlan>(db, plans)).value;
  // One class sync per period, including the first signing window.
  const marker = plans + "-scout";
  if ((await latest(db, marker)).value) return { saved: true };
  const saved = await latest<Notes>(db, path);
  const data = await readWar(
    await connectDynasty(league, process.env.DYNASTY_API_KEY!.trim()),
    room,
    saved.value ?? blankNotes(),
    saved.version,
  );
  const w = weekNumber(data.label, data.year);
  const aligned =
    w !== null
      ? w === room.currentWeek - 1
      : data.label.trim().toLowerCase() ===
        (room.periodLabel || formatWeekLabel(room.currentWeek))
          .trim()
          .toLowerCase();
  if (data.stale || !aligned) return;
  const rated = assess(data);
  await syncClass(db, league, row.user_id, data, rated);
  if (planned || !rated.length) {
    await append(db, marker, 0, { period: data.period });
    return {
      saved: true,
      rows: rated.length,
      three: rated.filter((r) => r.stars === 3).length,
    };
  }
  const plan: SnapshotPlan = {
    period: data.period,
    label: data.label,
    at: new Date().toISOString(),
    actions: actionPlan(rated),
  };
  // Create once. Concurrent runs cannot replace the original weekly plan.
  await append(db, plans, 0, plan);
  const stored = (await latest<SnapshotPlan>(db, plans)).value;
  if (stored?.period !== data.period || !Array.isArray(stored.actions))
    throw Error("Private report delayed");
  await append(db, marker, 0, { period: data.period });
  return {
    saved: true,
    week: data.label,
    rows: rated.length,
    actions: stored.actions.length,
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
