import { createWorker, PSM } from "tesseract.js";
import sharp from "sharp";
import eng from "@tesseract.js-data/eng";
import { archiveRules } from "../lib/leagueRules.ts";
import { chapters } from "../lib/rulebook.ts";
import { writeFile } from "node:fs/promises";

// Keep the bot token out of CDN requests. Store only the attachment path and
// extracted text, never a signed URL. The index ships in the member API only.
export async function scan(worker, src) {
  const opts = { limitInputPixels: 32000000 };
  const { width, height } = await sharp(src, opts).metadata();
  const w = Math.min(2600, width * 2, Math.round((4200 * width) / height));
  const base = sharp(src, opts)
    .flatten({ background: "#fff" })
    .resize(w)
    .greyscale()
    .normalize();
  const { channels } = await base
    .clone()
    .resize(96, 96, { fit: "fill" })
    .stats();
  if (channels[0].mean < 125) base.negate();
  const image = await base.sharpen({ sigma: 1.1 }).png().toBuffer();
  let best = { text: "", confidence: 0 };
  for (const mode of [PSM.AUTO, PSM.SINGLE_BLOCK]) {
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    const { data } = await worker.recognize(image);
    const score = (d) =>
      d.confidence * Math.sqrt(d.text.match(/[A-Za-z]{3,}/g)?.length || 0);
    if (score(data) > score(best))
      best = { text: data.text.trim(), confidence: data.confidence };
    if (best.confidence >= 88 && best.text.length > 400) break;
  }
  return best;
}
export async function scanner() {
  return createWorker("eng", 1, {
    langPath: eng.langPath,
    cacheMethod: "none",
    gzip: true,
  });
}
export async function indexRules(feed) {
  const index = {};
  try {
    await scanFiles(feed.posts, index);
  } catch {
    console.warn("Rulebook image scan interrupted");
  }
  const snapshot = archiveRules(feed, index);
  const sections = chapters(snapshot.book);
  const count = sections.reduce((sum, c) => sum + c.rules.length, 0);
  if (!count) throw Error("No searchable rules");
  await writeFile("lib/rule-index.json", JSON.stringify(snapshot));
  console.log(
    "Rulebook saved",
    count,
    "entries in",
    sections.length,
    "sections",
  );
}
async function scanFiles(posts, index) {
  const files = posts.flatMap((p) => p.files).filter((f) => f.image);
  if (!files.length) return;

  const worker = await scanner();
  try {
    for (const file of files.slice(0, 12)) {
      try {
        const url = new URL(file.url);
        if (
          !["cdn.discordapp.com", "media.discordapp.net"].includes(
            url.hostname,
          ) ||
          url.protocol !== "https:" ||
          !url.pathname.startsWith("/attachments/")
        )
          continue;
        const res = await fetch(url, {
          redirect: "error",
          signal: AbortSignal.timeout(12000),
        });
        if (
          !res.ok ||
          !res.body ||
          Number(res.headers.get("content-length")) > 16000000
        )
          throw Error();
        const chunks = [];
        let size = 0;
        for await (const chunk of res.body) {
          size += chunk.length;
          if (size > 16000000) throw Error();
          chunks.push(chunk);
        }
        const result = await scan(worker, Buffer.concat(chunks));
        if (result.text) index[url.pathname] = result.text;
        console.log(
          "Rulebook image",
          JSON.stringify({
            characters: result.text.length,
            confidence: result.confidence,
          }),
        );
      } catch {
        console.warn("Rulebook image unavailable");
      }
    }
  } finally {
    await worker.terminate();
  }

  console.log(
    "Rulebook indexed",
    Object.keys(index).length,
    "of",
    files.length,
  );
}
