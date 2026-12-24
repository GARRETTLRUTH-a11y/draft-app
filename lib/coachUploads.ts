import type { SupabaseClient } from "@supabase/supabase-js";
import { Invalid, type DeskView } from "./historyDesk";
import {
  coachBucket,
  mediaTypes,
  mediaExt,
  validMedia,
  maxPhoto,
  maxPhotos,
  maxVideo,
  verifyMediaList,
  type Ext,
} from "./coachDeparture";
export async function provisionCoachUploads(db: SupabaseClient) {
  const storage = db.storage;
  const missing = !(await storage.getBucket(coachBucket)).data;
  if (missing) {
    await storage.createBucket(coachBucket, {
      public: false,
      fileSizeLimit: maxVideo,
      allowedMimeTypes: Object.values(mediaTypes),
    });
  }
  await privateStore(db);
  return missing;
}
async function privateStore(db: SupabaseClient) {
  if ((await db.storage.getBucket(coachBucket)).data?.public !== false)
    throw new Invalid(
      "Private uploads are unavailable. Retry or remove the attachments.",
    );
  return db.storage.from(coachBucket);
}
export async function prepareUploads(
  db: SupabaseClient,
  key: string,
  types: Ext[],
) {
  if (
    !Array.isArray(types) ||
    !types.length ||
    types.length > maxPhotos + 1 ||
    types.some(
      (ext) => typeof ext !== "string" || !Object.hasOwn(mediaTypes, ext),
    )
  )
    throw new Invalid("Choose photos or an MP4, MOV or WebM video.");
  const paths = types.map((ext) => key + "/" + crypto.randomUUID() + "." + ext);
  verifyMediaList(key, paths);
  const store = await privateStore(db);
  return Promise.all(
    paths.map(async (path) => {
      const { data, error } = await store.createSignedUploadUrl(path, {
        upsert: false,
      });
      if (error || !data?.token)
        throw new Invalid("Could not start a private upload. Retry.");
      return { path, token: data.token };
    }),
  );
}
export function matchesFormat(ext: Ext, bytes: Uint8Array) {
  if (ext === "jpg")
    return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (ext === "webm")
    return (
      bytes[0] === 26 && bytes[1] === 69 && bytes[2] === 223 && bytes[3] === 163
    );
  return ["ftyp", "moov", "mdat", "wide", "free"].includes(
    new TextDecoder().decode(bytes.slice(4, 8)),
  );
}
export async function verifyUploads(
  db: SupabaseClient,
  key: string,
  paths: string[],
) {
  verifyMediaList(key, paths);
  if (!paths.length) return;
  const store = await privateStore(db);
  const { data: files } = await store.list(key, { limit: 1000 });
  const { data: links } = await store.createSignedUrls(paths, 120);
  const bad = () =>
    new Invalid(
      "An attachment could not be verified. Remove it and select it again.",
    );
  await Promise.all(
    paths.map(async (path) => {
      const ext = mediaExt(path);
      const meta = files?.find((f) => key + "/" + f.name === path)?.metadata;
      const url = links?.find((l) => l.path === path)?.signedUrl;
      if (
        !url ||
        !meta ||
        meta.mimetype !== mediaTypes[ext] ||
        !Number.isInteger(meta.size) ||
        meta.size < 12 ||
        meta.size > (ext === "jpg" ? maxPhoto : maxVideo)
      )
        throw bad();
      const r = await fetch(url, {
        headers: { Range: "bytes=0-31" },
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      const reader = r.body?.getReader();
      if (!reader || !r.ok) throw bad();
      try {
        const first = await reader.read();
        if (!first.value || !matchesFormat(ext, first.value)) throw bad();
      } finally {
        await reader.cancel();
      }
    }),
  );
}
export async function signCoachUploads(db: SupabaseClient, view: DeskView) {
  const paths = [
    ...new Set(
      [...view.stories, ...view.queue].flatMap((s) =>
        s.kind === "graveyard" && s.departure
          ? (s.media?.filter((p) => validMedia(s.departure!, p)) ?? [])
          : [],
      ),
    ),
  ];
  if (!paths.length) return;
  const store = await privateStore(db);
  for (let i = 0; i < paths.length; i += 80) {
    const batch = paths.slice(i, i + 80);
    const { data } = await store.createSignedUrls(batch, 3600);
    for (const f of data ?? []) {
      if (!f.path || !f.signedUrl || !batch.includes(f.path)) continue;
      view.uploads ??= {};
      view.uploads[f.path] = f.signedUrl;
    }
  }
}
