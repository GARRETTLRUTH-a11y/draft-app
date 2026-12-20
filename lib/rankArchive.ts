import { getCache } from "@vercel/functions";
import { get, put } from "@vercel/blob";
import { createHash } from "node:crypto";
import { isGenesisPreview } from "./previewScope";
import { rankingWeeks, type News } from "./newsroom";
import type { readSnapshot } from "./readDynasty";
import type { SeasonData } from "./season";

type Week = ReturnType<typeof rankingWeeks>[number];
type Scope = { league: number; id: string; room: SeasonData };
type FileData = { schema: 1; weeks: Week[] };
// Reconcile the open week at rollover. Once closed, preserve its exact score
// and roster even when the next week's ratings or team assignments change.
export function mergeWeeks(prior: Week[], current: Week[]) {
  const latest = current.at(-1);
  if (!latest) return prior;
  const saved = prior.filter((w) => w.season === latest.season).at(-1);
  if (saved && (saved.week > latest.week || saved.version >= latest.version))
    return prior;
  const next = prior.filter((w) => w.season !== latest.season);
  for (const week of current) {
    const old = prior.find(
      (w) => w.season === week.season && w.week === week.week,
    );
    if (!old || week.week === latest.week) next.push(week);
    else if (week.week !== saved?.week || old.rows.length !== week.rows.length)
      next.push(old);
    else {
      const changed = week.rows.some(
        (t) =>
          !old.rows.some(
            (o) =>
              o.name === t.name && t.wins === o.wins && t.losses === o.losses,
          ),
      );
      next.push(changed ? week : old);
    }
  }
  return next;
}
export function previewArchiveConfig(s: Pick<Scope, "id" | "league">) {
  // Only this branch carries the expected ID. Use the project connection's
  // short-lived OIDC credentials, never another store's read-write token.
  const storeId = process.env.GENESIS_HISTORY_STORE_ID;
  if (
    !isGenesisPreview() ||
    !storeId ||
    storeId !== process.env.GENESIS_ARCHIVE_STORE_ID ||
    !s.id ||
    !s.league
  )
    throw Error("Archive not configured");
  const hash = createHash("sha256")
    .update([s.league, s.id].join("/"))
    .digest("hex");
  return {
    path: "genesis-preview/v1/" + hash + ".json",
    options: {
      storeId,
      access: "private" as const,
    },
  };
}
export async function readArchive(scope: Scope) {
  const { path, options } = previewArchiveConfig(scope);
  const r = await get(path, { ...options, useCache: false });
  if (!r) return { weeks: [] as Week[], etag: undefined };
  if (r.statusCode !== 200 || r.blob.size > 4000000)
    throw Error("Archive read failed");
  const parsed: FileData = await new Response(r.stream).json();
  if (
    parsed.schema !== 1 ||
    !Array.isArray(parsed.weeks) ||
    !parsed.weeks.every(
      (w) =>
        Number.isInteger(w?.season) &&
        Number.isInteger(w.week) &&
        Array.isArray(w.rows),
    )
  )
    throw Error("Invalid archive");
  return { weeks: parsed.weeks, etag: r.blob.etag };
}
// The preview queue is recoverable while the store is being connected.
// It is never reported to the commissioner as a durable save.
export async function pendingWeeks(scope: Scope) {
  const key = "pending-" + previewArchiveConfig(scope).path;
  const pending = await getCache()
    .get(key)
    .catch(() => null);
  return Array.isArray(pending) ? (pending as Week[]) : [];
}
export function includePending(saved: Week[], pending: Week[]) {
  let next = saved;
  for (const year of new Set(pending.map((w) => w.season))) {
    next = mergeWeeks(
      next,
      pending.filter((w) => w.season === year),
    );
  }
  return next;
}
export async function saveArchive(
  scope: Scope,
  snap: Awaited<ReturnType<typeof readSnapshot>>,
  news: News,
) {
  if (!news.fresh || news.mismatches || news.issues.involvedGenesis)
    return "held";
  const { path, options } = previewArchiveConfig(scope);
  const queued = await pendingWeeks(scope);
  const nextWeek = rankingWeeks(scope.room, snap, scope.league, news.checkedAt);
  try {
    const { weeks, etag } = await readArchive(scope);
    const next = mergeWeeks(includePending(weeks, queued), nextWeek);
    if (next === weeks) return "unchanged";
    await put(
      path,
      JSON.stringify({ schema: 1, weeks: next } satisfies FileData),
      {
        ...options,
        contentType: "application/json",
        addRandomSuffix: false,
        allowOverwrite: !!etag,
        ifMatch: etag,
      },
    );
    return "saved";
  } catch (e) {
    const next = mergeWeeks(queued, nextWeek);
    if (next !== queued)
      await getCache()
        .set("pending-" + path, next, { ttl: 86400 * 30 })
        .catch(() => {});
    throw e;
  }
}
