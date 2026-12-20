import { get, put } from "@vercel/blob";
import { emptyRegister, validRegister } from "./legacyFeed";
import { previewArchiveConfig } from "./rankArchive";
import type { Register } from "./legacy";
type Scope = { league: number; id: string };
function location(scope: Scope) {
  const { path, options } = previewArchiveConfig(scope);
  return { path: "hall/" + path, options };
}
export async function readHall(scope: Scope) {
  const { path, options } = location(scope);
  const result = await get(path, { ...options, useCache: false });
  if (!result) return { data: emptyRegister(), etag: null };
  if (
    result.statusCode !== 200 ||
    !result.blob.etag ||
    result.blob.size > 1000000
  )
    throw Error("Unable to read Hall");
  const data: unknown = await new Response(result.stream).json();
  if (!validRegister(data)) throw Error("Unknown Hall format");
  return { data, etag: result.blob.etag };
}
export async function saveHall(
  scope: Scope,
  data: Register,
  etag: string | null,
) {
  const { path, options } = location(scope);
  if (!validRegister(data)) throw Error("Invalid Hall");
  await put(path, JSON.stringify(data), {
    ...options,
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: !!etag,
    ifMatch: etag ?? undefined,
  });
  const saved = await readHall(scope);
  if (JSON.stringify(saved.data) !== JSON.stringify(data))
    throw Error("Hall verification failed");
  return saved.data;
}
