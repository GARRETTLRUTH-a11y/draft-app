import test from "node:test";
import assert from "node:assert/strict";
import { linkedCover, imageName } from "../lib/weekIndex";
import { editionPosts } from "../lib/editionMatch";
import { sealEdition, editionFooter } from "../lib/editionSeal";
import { graphic } from "../lib/weekArt";
import { sendIssue } from "../lib/sendIssue";
import { splits } from "../lib/gameFlow";
const channel = "132456789012345678",
  guild = "234567890123456789",
  app = "312345678901234567";
const posts = sealEdition([
  "# Week 5 preview · 2029\n\n**Jump to**",
  "## Power Rankings\nA",
  "# Genesis SportsCenter • Week 4 recap\nResults",
  "## CPU Recaps\nStats",
  "## League Links\n[Genesis SportsCenter]\n" +
    editionFooter("https://genesiscfb.vercel.app/sportscenter?week=4"),
]);
const ids = posts.map((_, i) => "43215678901234567" + i);
test("Linked cover references only the sealed edition and rejects unrelated attachments", () => {
  const messages = posts
    .map((p, i) => ({
      content: i ? p : linkedCover(posts, ids, guild, channel),
      id: ids[i],
      author: { id: app, bot: true },
      channel_id: channel,
      type: 0,
      edited_timestamp: i ? null : "today",
      attachments: i ? [] : [{ filename: imageName(i) }],
    }))
    .reverse();
  const verify = () => editionPosts(messages, app, channel, 2029, 5);
  assert.equal(verify().length, 5);
  const first = messages.at(-1)!;
  first.content = first.content.replace(ids[1], ids[2]);
  assert.equal(verify().length, 0);
  first.content = linkedCover(posts, ids, guild, channel);
  first.attachments[0].filename = "other";
  assert.equal(verify().length, 0);
});
test("verified totals and halves only", () => {
  const side = {
    Score: 7,
    Quarters: [0, 7, 0, 0],
    Stats: { offYardsGained: 310, turnovers: 0 },
  };
  const s = splits(
    { Away: side, Home: { ...side, Score: 14 } },
    { name: "away", score: 7 },
    { name: "home", score: 14 },
  );
  assert.equal(s.half, null);
  assert.deepEqual(s.turnovers, [0, 0]);
  assert.deepEqual(s.yards, [310, 310]);
});
test("Image and text delivery edits the opening post without role pings", async (t) => {
  const before = process.env.DISCORD_APPLICATION_ID;
  process.env.DISCORD_APPLICATION_ID = app;
  process.env.DISCORD_BOT_TOKEN = "fake";
  t.after(() => {
    if (before) process.env.DISCORD_APPLICATION_ID = before;
    else delete process.env.DISCORD_APPLICATION_ID;
  });
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const body =
      init.body instanceof FormData
        ? JSON.parse(String(init.body.get("payload_json")))
        : JSON.parse(String(init.body));
    assert.deepEqual(body.allowed_mentions, { parse: [] });
    if (!count) assert.ok(init.body instanceof FormData);
    const id = init.method === "PATCH" ? ids[0] : ids[count++];
    return Response.json({
      id,
      author: { id: app },
      channel_id: channel,
      content: body.content,
      attachments: body.attachments,
    });
  });
  const live = await sendIssue(
    channel,
    guild,
    {
      posts,
      art: { 0: { title: "GENESIS", label: "WEEK 5", rows: ["Baylor"] } },
    },
    String,
    true,
  );
  assert.equal(count, 5);
  assert.equal(live[0], linkedCover(posts, ids, guild, channel));
});
test("Zero-filled extra slots are regulation, scoring after a fourth quarter tie is overtime",()=>{
 const check=(q:number[])=>splits({Away:{Score:7,Quarters:[7,0,0,0,0,0]},Home:{Score:10,Quarters:q}},{name:"A",score:7},{name:"B",score:10}).ot;
 assert.equal(check([7,0,0,3,0,0]),false);
 assert.equal(check([7,0,0,0,3,0]),true);
 assert.equal(check([0,0,0,0,10,0]),false);
});
