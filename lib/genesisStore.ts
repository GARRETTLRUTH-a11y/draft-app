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
  if (!(await db.storage.getBucket(vault)).data)
    await db.storage.createBucket(vault, {
      public: false,
      allowedMimeTypes: ["application/json"],
      fileSizeLimit: 12000000,
    });
  if ((await db.storage.getBucket(vault)).data?.public !== false)
    throw Error("Could not verify Genesis private storage");
}
export async function latest<T>(db: SupabaseClient, path: string) {
  const store = db.storage.from(vault);
  const result = await store.list(path, {
    sortBy: { column: "name", order: "desc" },
    limit: 1,
  });
  if (result.error) throw Error("Storage unavailable");
  const name = result.data[0]?.name;
  if (!name) return { version: 0, value: null };
  const { data } = await store.download(path + "/" + name);
  if (!data || !/^\d{12}\.json$/.test(name))
    throw Error("Snapshot unavailable");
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
