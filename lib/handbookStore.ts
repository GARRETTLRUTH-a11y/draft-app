import type { SupabaseClient } from "@supabase/supabase-js";
import { gunzipSync } from "node:zlib";
import { edition, cleanArticles, type Edition } from "./handbook";

// Independent of season writes, rollovers and Discord. A revision is immutable.
// Same-base concurrent publishers must compete for the very same object name.
const bucket = "genesis-private-rulebook";
const filename = (revision: number) =>
  "v" + String(revision).padStart(8, "0") + ".json";
export class RevisionConflict extends Error {}
export async function latestRevision(db: SupabaseClient) {
  const { data, error } = await db.storage
    .from(bucket)
    .list("", { sortBy: { column: "name", order: "desc" }, limit: 1 });
  if (error || !data) throw Error("Cannot list rulebook versions");
  if (!data.length) return 0;
  if (!/^v\d{8}\.json$/.test(data[0].name))
    throw Error("Unexpected rulebook file");
  return Number(data[0].name.slice(1, 9));
}
export async function readEdition(db: SupabaseClient, revision: number) {
  const { data, error } = await db.storage
    .from(bucket)
    .download(filename(revision));
  if (error || !data || data.size > 200000) throw Error("Cannot open rulebook");
  const book = edition(JSON.parse(await data.text()));
  if (book?.revision !== revision) throw Error("Invalid rulebook");
  return book;
}
export async function publishEdition(
  db: SupabaseClient,
  base: number,
  input: unknown,
) {
  const articles = cleanArticles(input);
  if (!articles || !Number.isSafeInteger(base) || base < 0 || base >= 99999999)
    throw Error("Invalid publication");
  if ((await latestRevision(db)) !== base) throw new RevisionConflict();
  const book: Edition = {
    revision: base + 1,
    articles,
    published: new Date().toISOString(),
  };
  const { error } = await db.storage
    .from(bucket)
    .upload(filename(book.revision), Buffer.from(JSON.stringify(book)), {
      upsert: false,
      contentType: "application/json",
      cacheControl: "0",
    });
  if (error) {
    if ((await latestRevision(db)) > base) throw new RevisionConflict();
    throw Error("Upload unsuccessful");
  }
  return readEdition(db, book.revision);
}

// Only run from the validated production build, never from a browser request.
export async function initializeBook(db: SupabaseClient, seed: string) {
  const entry = await db.storage.getBucket(bucket);
  if (!entry.data) {
    const created = await db.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: 200000,
      allowedMimeTypes: ["application/json"],
    });
    if (created.error) throw Error("Cannot provision private rulebook storage");
  }
  const verified = await db.storage.getBucket(bucket);
  if (verified.error || verified.data?.public !== false)
    throw Error("Rulebook storage is not private");
  const rev = await latestRevision(db);
  if (rev) return readEdition(db, rev);
  const articles = cleanArticles(
    JSON.parse(gunzipSync(Buffer.from(seed, "base64")).toString("utf8")),
  );
  if (articles?.length !== 14) throw Error("Incomplete PDF import");
  return publishEdition(db, 0, articles);
}
