import type { SupabaseClient } from "@supabase/supabase-js";
import { genesisRoom } from "./genesisRelease";
import { latest, append } from "./genesisStore";
import { type Gallery, type View, visibleImages } from "./imageGallery";

const key = "media/" + genesisRoom + "/chatgpt-v1";
export const readGallery = (db: SupabaseClient) => latest<Gallery>(db, key);
export const writeGallery = (db: SupabaseClient, v: number, g: Gallery) =>
  append(db, key, v, g);
export const photoKey = (id: string, full = false) =>
  "gallery/" + (full ? "large/" : "tiles/") + id + ".webp";
export async function privateImages(db: SupabaseClient) {
  const bucket = "genesis-history-library";
  if ((await db.storage.getBucket(bucket)).data?.public !== false)
    throw Error("Private storage unavailable");
  return db.storage.from(bucket);
}

export async function galleryView(
  db: SupabaseClient,
  owner: boolean,
): Promise<View> {
  const { version, value: g } = await readGallery(db);
  const photos = g ? visibleImages(g, owner) : [];
  const urls: Record<string, string> = {};
  if (photos.length) {
    const store = await privateImages(db);
    for (let i = 0; i < photos.length; i += 100) {
      const keys = new Map(
        photos.slice(i, i + 100).map((p) => [photoKey(p.id), p.id]),
      );
      const result = await store.createSignedUrls([...keys.keys()], 1200);
      if (result.error) throw Error("Private thumbnails unavailable");
      for (const x of result.data || []) {
        const id = x.path && keys.get(x.path);
        if (id && x.signedUrl) urls[id] = x.signedUrl;
      }
    }
  }
  return {
    owner,
    photos,
    urls,
    revision: version,
    auto: g?.auto ?? false,
    name: g?.name || "",
    importing: !g?.complete,
    skipped: owner && g ? g.skipped + Object.keys(g.failed).length : 0,
  };
}
