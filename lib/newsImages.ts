import { adminDB, latest, append, prepareVault } from "./genesisStore";
import { createHash } from "node:crypto";
import { stripIndex } from "./weekIndex";
export type Photos = Record<string, string>;
function key(channel: string, posts: string[]) {
  return (
    "news-art/" +
    channel +
    "/" +
    createHash("sha256")
      .update(JSON.stringify(posts.map(stripIndex)))
      .digest("hex")
  );
}
export async function photos(channel: string, posts: string[]) {
  return (await latest<Photos>(adminDB(), key(channel, posts))).value;
}
export async function storePhotos(
  channel: string,
  posts: string[],
  images: Photos,
) {
  const db = adminDB();
  await prepareVault(db);
  await append(db, key(channel, posts), 0, images);
  const saved = await photos(channel, posts);
  if (!saved || Object.keys(images).some((i) => saved[i] !== images[i]))
    throw Error("Could not verify News Room images");
}
export function png(bytes: ArrayBuffer) {
  const b = Buffer.from(bytes);
  if (
    b.length > 2000000 ||
    b.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
  )
    throw Error("Check graphic");
  return "data:image/png;base64," + b.toString("base64");
}
