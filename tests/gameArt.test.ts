import { test } from "node:test";
import assert from "node:assert/strict";
import { scanDay } from "../lib/gallerySync";
import { gameArt } from "../lib/gameArt";

const channel = "1261783195687452712";
const file = (id: string, filename = "meme.png") => ({
  id,
  filename,
  size: 123,
  url:
    "https://cdn.discordapp.com/attachments/" +
    channel +
    "/" +
    id +
    "/" +
    filename,
});
const a = file("1261783195687452713"),
  b = file("1261783195687452714");
const m = {
  id: "1261783195687452716",
  channel_id: channel,
  author: { username: "coach" },
  timestamp: "",
  attachments: [a, b],
};
const fresh = () => ({
  after: "1261783195687452715",
  channel,
  done: [] as string[],
  tries: 0,
});
test("resume in the same post after a failed attachment without copying the first again", async () => {
  const state = fresh(),
    ids: string[] = [];
  const run = () =>
    scanDay(
      state,
      [m],
      () => true,
      async (_, f) => {
        ids.push(f.id);
        if (ids.length === 2) throw Error();
      },
      () => assert.fail(),
    );
  assert.equal(await run(), false);
  assert.equal(state.after, fresh().after);
  assert.equal(await run(), true);
  await run();
  assert.deepEqual(ids, [a.id, b.id, b.id]);
  assert.equal(state.after, m.id);
});
test("ignore bots, webhooks, spoilers, links and foreign channels", async () => {
  const state = fresh();
  const rows = [
    { ...m, author: { ...m.author, bot: true } },
    { ...m, webhook_id: "hook" },
    { ...m, attachments: [file(a.id, "SPOILER_meme.png")] },
    { ...m, attachments: [], content: "https://example.com/meme.jpg" },
  ].map((v, i) => ({ ...v, id: String(BigInt(m.id) + BigInt(i)) }));
  let copied = 0;
  const scan = (r: typeof rows) =>
    scanDay(
      state,
      r,
      () => true,
      async () => {
        copied++;
      },
      () => assert.fail(),
    );
  await scan(rows.reverse());
  assert.equal(copied, 0);
  await assert.rejects(scan(rows.map((v) => ({ ...v, channel_id: b.id }))));
});
test("recognize generation markers and named memes and exclude identifiable captures", async () => {
  const buf = Buffer.from("image");
  assert.equal(await gameArt(buf, "ChatGPT_Image_Dec.png"), "filename");
  assert.equal(await gameArt(buf, "my-meme-1.jpg"), "filename");
  assert.equal(
    await gameArt(Buffer.from("trainedAlgorithmicMedia"), "IMG.png"),
    "metadata",
  );
  assert.equal(await gameArt(buf, "IMG_1234.jpg"), undefined);
  assert.equal(await gameArt(buf, "Screenshot_2026.png"), undefined);
  assert.equal(await gameArt(buf, "scoreboard.png"), undefined);
  assert.equal(
    await gameArt(Buffer.from("Exif\x00\x00iPhone"), "meme.png"),
    undefined,
  );
});

test("skip past a permanently unavailable file once and continue with the others", async () => {
  const state = fresh();
  let lost = 0,
    copied = 0;
  for (let i = 0; i < 5; i++)
    await scanDay(
      state,
      [m],
      () => true,
      async (_, f) => {
        if (f === a) throw Error();
        copied++;
      },
      () => lost++,
    );
  assert.equal(lost, 1);
  assert.equal(copied, 1);
  assert.equal(state.after, m.id);
});
