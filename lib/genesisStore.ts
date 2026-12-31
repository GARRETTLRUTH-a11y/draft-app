import { createClient, type SupabaseClient } from "@supabase/supabase-js";
export const vault = "genesis-league-desk";
export function adminDB() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
export async function prepareVault(db: SupabaseClient) {
  const current = await db.storage.getBucket(vault);
  if (!current.error && current.data?.public === false) return;
  if (!current.data)
    await db.storage.createBucket(vault, {
      public: false,
      allowedMimeTypes: ["application/json"],
      fileSizeLimit: 12000000,
    });
  if ((await db.storage.getBucket(vault)).data?.public !== false)
    throw Error("Could not verify Genesis private storage");
}
// Share only concurrent checks on the same client. Never reuse a privacy
// decision for a later request, a retry, or an independent write.
const verifying = new WeakMap<SupabaseClient, Promise<void>>();
export function verifyVault(db: SupabaseClient) {
  const pending = verifying.get(db);
  if (pending) return pending;
  const check = Promise.resolve(db.storage.getBucket(vault)).then(({ data, error }) => {
    if (error || data?.public !== false) throw Error("Private storage unavailable");
  }).finally(() => verifying.delete(db));
  verifying.set(db, check);
  return check;
}

async function latestName(db: SupabaseClient, path: string) {
  const store = db.storage.from(vault);
  const result = await store.list(path, {
    sortBy: { column: "name", order: "desc" },
    limit: 1,
  });
  if (result.error) throw Error("Storage unavailable");
  const name = result.data[0]?.name;
  if (name && !/^\d{12}\.json$/.test(name)) throw Error("Snapshot unavailable");
  return name;
}

// The ledger is append-only (upsert: false). A new claim, retry or manual
// assignment always has a new filename, even on a different worker.
export async function latestVersion(db: SupabaseClient, path: string) {
  const name = await latestName(db, path);
  return name ? Number(name.split(".")[0]) : 0;
}

export async function latest<T>(db: SupabaseClient, path: string) {
  const name = await latestName(db, path);
  if (!name) return { version: 0, value: null };
  const { data } = await db.storage.from(vault).download(path + "/" + name);
  if (!data) throw Error("Snapshot unavailable");
  return {
    version: Number(name.split(".")[0]),
    value: JSON.parse(await data.text()) as T,
  };
}
export async function append(
  db: SupabaseClient,
  path: string,
  version: number,
  value: unknown,
) {
  const { error } = await db.storage
    .from(vault)
    .upload(
      path + "/" + String(version + 1).padStart(12, "0") + ".json",
      Buffer.from(JSON.stringify(value)),
      { cacheControl: "0", contentType: "application/json", upsert: false },
    );
  return !error;
}
