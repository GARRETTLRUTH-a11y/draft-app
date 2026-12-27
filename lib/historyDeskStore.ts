import { restoreChampions } from "./hallChampions";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Changed, type Desk, type Story, type DeskView } from "./historyDesk";
const bucket = "genesis-history-library";
export async function loadDesk(db: SupabaseClient): Promise<Desk> {
  const store = db.storage.from(bucket);
  const latest = await store.list("reviews", {
    sortBy: { column: "name", order: "desc" },
    limit: 1,
  });
  if (latest.error) throw Error("Missing storage");
  const key = latest.data[0]?.name;
  async function read(path: string) {
    const { data, error } = await store.download(path);
    if (!data || error) throw Error("Unavailable");
    return JSON.parse(await data.text());
  }
  const d: Desk = key
    ? await read("reviews/" + key)
    : { version: 0, published: [], requests: [] };
  if (
    !Number.isSafeInteger(d.version) ||
    !Array.isArray(d.requests) ||
    !Array.isArray(d.published)
  )
    throw Error("Invalid archive");
  // Existing reviews can predate the graveyard import. Merge once and retain
  // every decision (including skips and removals) on subsequent revisions.
  if (!key || !d.requests.some((r) => r.kind === "graveyard" && r.source)) {
    const sources = await store.list("imports");
    if (sources.error) throw Error("Unable to verify sources");
    const known = new Set([...d.requests, ...d.published].map((r) => r.id));
    const names = key ? [] : ["season.json", "hall.json"];
    if (sources.data.some((x) => x.name === "graveyard.json"))
      names.push("graveyard.json");
    for (const name of names) {
      if (!sources.data.some((x) => x.name === name))
        throw Error("Missing historical snapshot");
      const entries: Story[] = await read("imports/" + name);
      for (const row of entries) {
        if (known.has(row.id)) continue;
        known.add(row.id);
        d.requests.push({ ...row, status: "pending" });
      }
    }
  }
  for (const row of [...d.published, ...d.requests]) restoreChampions(row);
  return d;
}
export async function saveDesk(db: SupabaseClient, d: Desk) {
  const bytes = Buffer.from(JSON.stringify(d));
  if (bytes.length > 11500000) throw Error("Storage limit");
  const key = "reviews/v" + String(d.version).padStart(10, "0") + ".json";
  const { error } = await db.storage.from(bucket).upload(key, bytes, {
    cacheControl: "0",
    upsert: false,
    contentType: "application/json",
  });
  if (error) {
    if ((await loadDesk(db)).version >= d.version)
      throw new Changed(
        "Another change was saved. Refresh before reviewing again.",
      );
    throw Error("Write failed");
  }
}
export async function signPhotos(db: SupabaseClient, view: DeskView) {
  const ids = [
    ...new Set(
      [...view.stories, ...view.queue]
        .flatMap((s) => s.photos || [])
        .filter((x) => /^\d{15,21}$/.test(x)),
    ),
  ];
  if (!ids.length) return;
  const { data } = await db.storage.from(bucket).createSignedUrls(
    ids.map((id) => "art/" + id + ".webp"),
    1800,
  );
  for (const item of data || []) {
    const id = item.path?.match(/^art\/(\d+)\.webp$/)?.[1];
    if (id && item.signedUrl) view.images[id] = item.signedUrl;
  }
}

// Only sign files from entries the current viewer can already read.
export async function signFilms(db: SupabaseClient, view: DeskView) {
  const ids = [
    ...new Set(
      [...view.stories, ...view.queue].flatMap((s) =>
        s.kind === "graveyard" && s.film && /^\d{15,21}$/.test(s.film)
          ? [s.film]
          : [],
      ),
    ),
  ];
  if (!ids.length) return;
  const storage = db.storage.from("genesis-history-media");
  const paths = ids.flatMap((id) => [
    "graveyard/" + id + ".mp4",
    "graveyard/" + id + ".jpg",
  ]);
  const { data } = await storage.createSignedUrls(paths, 3600);
  const urls = new Map((data ?? []).map((item) => [item.path, item.signedUrl]));
  for (const id of ids) {
    const key = "graveyard/" + id;
    const url = urls.get(key + ".mp4");
    if (url) {
      view.films ??= {};
      view.films[id] = { url, poster: urls.get(key + ".jpg") || undefined };
    }
  }
}
export async function signFiles(db: SupabaseClient, view: DeskView) {
  const allowed = new Set(
    [...view.stories, ...view.queue]
      .filter((s) => s.kind === "graveyard" && (s.missing || s.film))
      .map((s) => s.film || s.source?.split("/").at(-1))
      .filter(Boolean),
  );
  if (!allowed.size) return;
  const store = db.storage.from("genesis-history-files");
  const { data } = await store.list("graveyard");
  const paths = (data || [])
    .filter(
      (f) =>
        /^\d{15,21}-\d{15,21}\.[a-z0-9]{2,5}$/.test(f.name) &&
        allowed.has(f.name.split("-")[0]),
    )
    .map((f) => "graveyard/" + f.name);
  if (!paths.length) return;
  const signed = await store.createSignedUrls(paths, 1800, { download: true });
  for (const item of signed.data || []) {
    if (!item.path || !item.signedUrl || !paths.includes(item.path)) continue;
    const message = item.path.split("/")[1].split("-")[0];
    const ext = item.path.split(".").at(-1)!;
    view.files ??= {};
    (view.files[message] ??= []).push({ ext, url: item.signedUrl });
  }
}

export async function signOriginals(db: SupabaseClient, view: DeskView) {
  // Original uploads exist only for the migrated season and Hall entries.
  const ids = new Set(view.stories
    .filter(s => s.kind !== "graveyard" && s.source)
    .flatMap(s => s.photos ?? [])
    .filter(id => /^\d{15,21}$/.test(id)));
  if (!ids.size) return;
  const { data } = await db.storage.from("genesis-history-originals")
    .createSignedUrls([...ids].map(id => "images/" + id), 1800);
  for (const file of data ?? []) {
    const id = file.path?.match(/^images\/(\d+)$/)?.[1];
    if (id && ids.has(id) && file.signedUrl) {
      view.originals ??= {};
      view.originals[id] = file.signedUrl;
    }
  }
}
