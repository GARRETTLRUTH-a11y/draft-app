import { png, storePhotos, type Photos } from "./newsImages";
import { linkedCover } from "./weekIndex";
import { graphic } from "./weekArt";
import type { Issue } from "./magazine";
import { ReviewError } from "./dynasty";

async function request(
  channel: string,
  body: Record<string, unknown>,
  edit?: string,
) {
  const headers: Record<string, string> = {
    Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
  };
  headers["Content-Type"] = "application/json";
  const payload = JSON.stringify(body);
  for (let i = 0; i < 5; i++) {
    const res = await fetch(
      "https://discord.com/api/v10/channels/" +
        channel +
        "/messages" +
        (edit ? "/" + edit : ""),
      {
        method: edit ? "PATCH" : "POST",
        headers,
        body: payload,
        redirect: "error",
        signal: AbortSignal.timeout(13000),
      },
    );
    const msg = await res.json();
    if (res.status === 429 && msg.retry_after > 0 && msg.retry_after <= 12) {
      await new Promise((r) =>
        setTimeout(r, Math.ceil(msg.retry_after * 1000) + 250),
      );
      continue;
    }
    if (
      !res.ok ||
      msg.channel_id !== channel ||
      msg.author?.id !== process.env.DISCORD_APPLICATION_ID?.trim() ||
      msg.content !== body.content ||
      !msg.id ||
      (edit && msg.id !== edit) ||
      msg.attachments?.length
    )
      throw new ReviewError(
        "Check Discord delivery (" + res.status + "). Originals retained.",
      );
    return String(msg.id);
  }
  throw new ReviewError("Discord rate limit. Check delivery before retrying.");
}
export async function sendIssue(
  channel: string,
  guild: string,
  { posts, art }: Issue,
  nonce: (i: number) => string,
  quiet: boolean,
  record?: (i: number, state: "reserved" | "posted") => Promise<void>,
  previous: string[] = [],
) {
  if (
    ![channel, guild].every((s) => /^[1-9]\d{15,20}$/.test(s)) ||
    channel === process.env.DISCORD_CHANNEL_ID?.trim() ||
    posts.some((p) => !p.trim() || p.length > 2000)
  )
    throw new ReviewError("Check weekly destination and lengths.");
  const index = posts[0]?.endsWith("**Jump to**");
  if (index)
    linkedCover(
      posts,
      posts.map(() => channel),
      guild,
      channel,
    );
  const images: Photos = {};
  for (const [i, item] of Object.entries(art))
    images[i] = png(await (await graphic(item)).arrayBuffer());
  if (Object.keys(images).length) await storePhotos(channel, posts, images);
  const ids = [...previous];
  for (const [i, content] of posts.entries()) {
    if (i < previous.length) continue;
    await record?.(i, "reserved");
    ids.push(
      await request(channel, {
        content,
        allowed_mentions: { parse: [] },
        flags: quiet || i ? 4100 : 4,
        nonce: nonce(i),
        enforce_nonce: true,
      }),
    );
    await record?.(i, "posted");
  }
  const live = [...posts];
  if (index) {
    live[0] = linkedCover(posts, ids, guild, channel);
    await request(
      channel,
      { content: live[0], allowed_mentions: { parse: [] } },
      ids[0],
    );
  }
  return live;
}

export async function editWeeklyPost(
  channel: string,
  id: string,
  content: string,
) {
  await request(
    channel,
    { content, allowed_mentions: { parse: [] }, attachments: [], flags: 4 },
    id,
  );
}
