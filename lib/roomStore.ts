import { get, put } from "@vercel/blob";
import { previewArchiveConfig } from "./rankArchive";
import { blank, type Patch } from "./roomPreview";
import type { SeasonData } from "./season";
type Scope = { league: number; id: string; room: SeasonData };
function location(scope: Scope) {
  const { path, options } = previewArchiveConfig(scope);
  return { path: "operations/" + scope.room.seasonYear + "/" + path, options };
}
export async function readOperations(scope: Scope) {
  const { path, options } = location(scope);
  const result = await get(path, { ...options, useCache: false });
  if (!result)
    return {
      data: blank(scope.room.seasonYear, scope.room.currentWeek),
      etag: null,
    };
  if (
    result.statusCode !== 200 ||
    !result.blob.etag ||
    result.blob.size > 2500000
  )
    throw Error("Preview unavailable");
  const data = (await new Response(result.stream).json()) as Patch;
  if (
    !Number.isSafeInteger(data.version) ||
    data.season !== scope.room.seasonYear ||
    !Array.isArray(data.marks) ||
    !Array.isArray(data.games)
  )
    throw Error("Preview invalid");
  return { data, etag: result.blob.etag };
}
export async function writeOperations(
  scope: Scope,
  data: Patch,
  etag: string | null,
) {
  const { path, options } = location(scope);
  const body = JSON.stringify(data);
  if (Buffer.byteLength(body) > 2400000) throw Error("Preview full");
  await put(path, body, {
    ...options,
    allowOverwrite: !!etag,
    ifMatch: etag ?? undefined,
    contentType: "application/json",
    addRandomSuffix: false,
  });
  const result = await readOperations(scope);
  if (JSON.stringify(result.data) !== body) throw Error("Preview changed");
}
