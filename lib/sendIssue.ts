import { linkedCover, imageName } from "./weekIndex";
import { graphic } from "./weekArt";
import type { Issue } from "./magazine";
import { ReviewError } from "./dynasty";

async function request(
  channel: string,
  body: Record<string, unknown>,
  file?: { image: Blob; name: string },
  edit?: string,
) {
  const headers: Record<string, string> = {
    Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
  };
  let payload: FormData | string;
  if (file) {
    payload = new FormData();
    payload.append(
      "payload_json",
      JSON.stringify({
        ...body,
        attachments: [{ id: 0, filename: file.name }],
      }),
    );
    payload.append("files[0]", file.image, file.name);
  } else {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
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
      (file && msg.attachments?.[0]?.filename !== file.name)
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
  const images = new Map<number, Blob>();
  for (const [i, item] of Object.entries(art))
    images.set(+i, await graphic(item));
  const ids: string[] = [];
  for (const [i, content] of posts.entries()) {
    await record?.(i, "reserved");
    const image = images.get(i);
    ids.push(
      await request(
        channel,
        {
          content,
          allowed_mentions: { parse: [] },
          flags: quiet || i ? 4100 : 4,
          nonce: nonce(i),
          enforce_nonce: true,
        },
        image ? { image, name: imageName(i) } : undefined,
      ),
    );
    await record?.(i, "posted");
  }
  const live = [...posts];
  if (index) {
    live[0] = linkedCover(posts, ids, guild, channel);
    await request(
      channel,
      { content: live[0], allowed_mentions: { parse: [] } },
      undefined,
      ids[0],
    );
  }
  return live;
}
