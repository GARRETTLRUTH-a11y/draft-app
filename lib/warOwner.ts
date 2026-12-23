import type { SupabaseClient } from "@supabase/supabase-js";
import { genesisRoom } from "./genesisRelease";
import { vault } from "./genesisStore";

// The first verified release binds the original draft and season owner.
// A new host cannot inherit the private board. Never enroll a caller at runtime.
const key = "war-room/" + genesisRoom + "/owner-v1.json";
export async function matchesWarOwner(db: SupabaseClient, uid: string) {
  if (!uid || (await db.storage.getBucket(vault)).data?.public !== false)
    return false;
  const { data, error } = await db.storage.from(vault).download(key);
  if (error || !data) return false;
  const binding = JSON.parse(await data.text());
  return binding.room === genesisRoom && binding.owner === uid;
}
export async function bindWarOwner(db: SupabaseClient, uid: string) {
  if (!uid || (await db.storage.getBucket(vault)).data?.public !== false)
    throw Error("Private vault required");
  if (await matchesWarOwner(db, uid)) return;
  const { error } = await db.storage
    .from(vault)
    .upload(
      key,
      Buffer.from(JSON.stringify({ room: genesisRoom, owner: uid })),
      { contentType: "application/json", cacheControl: "0", upsert: false },
    );
  if (error || !(await matchesWarOwner(db, uid)))
    throw Error("Original account verification failed");
}
