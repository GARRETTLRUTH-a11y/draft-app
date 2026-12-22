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
