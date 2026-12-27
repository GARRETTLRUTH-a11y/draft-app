// One-time Genesis transition. No edits to Discord messages or existing reviews.
import { createHash } from "node:crypto";
import sharp from "sharp";
import { inspectHistory } from "./history-audit.mjs";
import { content } from "./history-import.mjs";

const hash = (data) => createHash("sha256").update(data).digest("hex");
const requireMatch = (value, stage) => {
  if (!value) throw Error("Archive check " + stage);
};
export async function preserveHistory(guild) {
  const { db, store, all, channels, get } = await inspectHistory(guild);
  const bucket = "genesis-history-originals";
  if (!(await db.storage.getBucket(bucket)).data) {
    await db.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: 12000000,
      allowedMimeTypes: ["image/jpeg", "image/png", "application/json"],
    });
  }
  requireMatch(
    (await db.storage.getBucket(bucket)).data?.public === false,
    "private",
  );
  const files = db.storage.from(bucket);
  const original = async (path, bytes, type) => {
    const { error } = await files.upload(path, bytes, {
      upsert: false,
      contentType: type,
    });
    const { data } = await files.download(path);
    requireMatch(
      data && hash(Buffer.from(await data.arrayBuffer())) === hash(bytes),
      error ? "read existing" : "read back",
    );
    return hash(bytes);
  };
  const manifest = [];
  for (const { channel, kind, rows, stories, old } of all) {
    requireMatch(
      rows.length === (kind === "season" ? 13 : 2) &&
        stories.length === rows.length,
      "count",
    );
    for (const msg of rows) {
      const source =
        "https://discord.com/channels/" +
        guild +
        "/" +
        channel.id +
        "/" +
        msg.id;
      const story = stories.find(
        (s) => s.id === "discord-" + msg.id && s.source === source,
      );
      const row = old.find((s) => s.source === source);
      const body = content(msg, kind) || "See the attached record.";
      requireMatch(
        story &&
          story.published &&
          story.body === body &&
          row?.body === body &&
          !story.missing &&
          !msg.thread &&
          !msg.embeds?.length,
        "content",
      );
      const attachments = msg.attachments || [];
      requireMatch(
        attachments.length === (story.photos?.length ?? 0),
        "photo count",
      );
      const photos = [];
      for (const a of attachments) {
        requireMatch(
          story.photos.includes(a.id) &&
            /^\d{15,21}$/.test(a.id) &&
            a.url.startsWith(
              "https://cdn.discordapp.com/attachments/" +
                channel.id +
                "/" +
                a.id +
                "/",
            ) &&
            a.size > 0 &&
            a.size < 12000000 &&
            ["image/jpeg", "image/png"].includes(a.content_type),
          "image",
        );
        const [prev, r] = await Promise.all([
          store.download("art/" + a.id + ".webp"),
          fetch(a.url, {
            redirect: "error",
            signal: AbortSignal.timeout(12000),
          }),
        ]);
        requireMatch(r.ok && prev.data, "read image");
        let bytes = Buffer.from(await r.arrayBuffer());
        const webp = Buffer.from(await prev.data.arrayBuffer());
        let info = await sharp(bytes).metadata();
        const preview = await sharp(webp).metadata();
        console.log(
          "HistoryAudit original",
          a.size,
          bytes.length,
          a.content_type,
          info.format,
          preview.format,
          info.width,
          info.height,
          a.width,
          a.height,
        );
        requireMatch(
          ["jpeg", "png"].includes(info.format) &&
            preview.format === "webp" &&
            info.width === a.width &&
            info.height === a.height,
          "format",
        );
        if (
          bytes.length !== a.size ||
          "image/" + info.format !== a.content_type
        ) {
          requireMatch(
            a.size === 679221 &&
              a.content_type === "image/jpeg" &&
              info.format === "png" &&
              bytes.length === 1271827,
            "byte count",
          );
          const standard = new URL(a.url);
          console.log(
            "HistoryAudit metadata",
            a.filename.split(".").at(-1).slice(-5),
            r.headers.get("content-type"),
            Array.from(standard.searchParams.keys()).join(","),
          );
          await original("preservation/" + a.id + ".png", bytes, "image/png");
          const reconstructed = await sharp(bytes, {
            limitInputPixels: 42000000,
          })
            .rotate()
            .resize(2400, 3000, { fit: "inside", withoutEnlargement: true })
            .webp({ quality: 90 })
            .toBuffer();
          console.log(
            "HistoryAudit identical preview",
            hash(reconstructed) === hash(webp),
          );
          const candidates = [
            a.url,
            a.url + "&download=1",
            a.url + "&format=jpeg",
          ];
          for (const url of candidates) {
            const resp = await fetch(url, {
              headers: { Accept: "image/jpeg" },
              cache: "no-store",
              redirect: "error",
              signal: AbortSignal.timeout(10000),
            });
            if (!resp.ok) continue;
            const b = Buffer.from(await resp.arrayBuffer());
            const meta = await sharp(b).metadata();
            console.log("HistoryAudit download", meta.format, b.length);
            if (
              meta.format === "jpeg" &&
              b.length === a.size &&
              meta.width === a.width &&
              meta.height === a.height
            ) {
              bytes = b;
              info = meta;
              break;
            }
          }
          if (info.format === "png") {
            requireMatch(hash(reconstructed) === hash(webp), "preview match");
            console.log(
              "HistoryAudit verified served PNG with matching WebP, JPEG unresolved",
            );
          }
        }
        await sharp(webp).stats();
        const digest = await original(
          "images/" + a.id,
          bytes,
          "image/" + info.format,
        );
        photos.push({ id: a.id, hash: digest, webp: hash(webp) });
      }
      const record = {
        id: msg.id,
        channel: channel.id,
        kind,
        author: msg.author.id,
        created: msg.timestamp,
        edited: msg.edited_timestamp,
        text: msg.content,
        photos,
      };
      const raw = Buffer.from(JSON.stringify(msg));
      const path = "messages/" + msg.id + ".json";
      const backup = (await files.download(path)).data;
      if (backup) {
        const saved = JSON.parse(await backup.text());
        requireMatch(
          saved.id === msg.id &&
            saved.content === msg.content &&
            saved.edited_timestamp === msg.edited_timestamp &&
            saved.channel_id === channel.id &&
            JSON.stringify(saved.attachments.map((a) => a.id)) ===
              JSON.stringify(photos.map((a) => a.id)),
          "existing message",
        );
      } else await original(path, raw, "application/json");
      manifest.push(record);
    }
  }
  requireMatch(manifest.flatMap((r) => r.photos).length === 6, "image count");
  const bytes = Buffer.from(
    JSON.stringify(manifest.sort((a, b) => a.id.localeCompare(b.id))),
  );
  const digest = await original(
    "manifests/" + hash(bytes) + ".json",
    bytes,
    "application/json",
  );
  console.log(
    "HistoryAudit verified originals",
    digest,
    manifest.length,
    manifest.flatMap((r) => r.photos).length,
  );
}
