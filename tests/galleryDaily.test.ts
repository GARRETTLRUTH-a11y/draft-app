import { test } from "node:test";
import assert from "node:assert/strict";
import {
  eastern,
  pickMemory,
  gameDayChat,
  checkDailyGallery,
  dailyGallery,
  galleryToday,
  nextMatch,
  memoryPayload,
} from "../lib/galleryDaily";
import type { Photo } from "../lib/imageGallery";
import { PVP_PARENT_CHANNEL_ID } from "../lib/discordPvpThreads";
import { adminDB } from "../lib/genesisStore";
import { GET } from "../app/api/genesis/images/scheduled/route";

const guild = "123456789012345678";
const chat = {
  id: "123456789012345679",
  guild_id: guild,
  type: 0,
  name: "gameday-chat-⭐",
};
const p: Photo = {
  id: "a".repeat(64),
  date: "2025-12-25T02:00:00Z",
  status: "published",
  message: "123456789012345680",
  author: "Contributor",
  caption: "Week 5 @everyone",
  width: 300,
  height: 400,
  team: "",
  season: "",
  category: "League life",
};
const day = "2026-12-24";
const now = new Date(day + "T22:00:04Z");
test("5 pm in New York has one delivery window through both clock changes", () => {
  for (const [date, hour] of [
    ["2026-03-07", 22],
    ["2026-03-08", 21],
    ["2026-10-31", 21],
    ["2026-11-01", 22],
  ] as const) {
    const t = Date.parse(date + "T" + hour + ":00:00Z");
    assert.deepEqual(eastern(new Date(t)), { day: date, due: true });
    for (const offset of [-60, -1, 16, 60])
      assert.equal(eastern(new Date(t + offset * 60000)).due, false);
  }
});
test("Only exact earlier Eastern anniversaries qualify. Skip empty days, hidden, pending, today and future.", () => {
  assert.equal(pickMemory([p], "2026-12-25"), undefined);
  assert.equal(pickMemory([p], "2025-12-24"), undefined);
  assert.equal(pickMemory([p], "2024-12-24"), undefined);
  assert.equal(
    pickMemory(
      [
        { ...p, status: "pending" },
        { ...p, status: "hidden" },
      ],
      day,
    ),
    undefined,
  );
  assert.equal(pickMemory([p], day)?.original, "2025-12-24");
  const second = { ...p, id: "b".repeat(64) };
  assert.equal(
    pickMemory([p, second], day, { [p.id]: "2025-12-24" })?.photo.id,
    second.id,
  );
  const leap = { ...p, date: "2024-02-29T18:00:00Z" };
  assert.equal(nextMatch([leap], "2025-01-01"), "2028-02-29");
  assert.equal(pickMemory([leap], "2025-02-28"), undefined);
  assert.equal(nextMatch([p], day), day);
  const payload = memoryPayload(pickMemory([p], day)!, day);
  assert.match(payload.embeds[0].title, /On This Day · December 24, 2025/);
  assert.deepEqual(payload.allowed_mentions.parse, []);
  assert.equal(payload.enforce_nonce, true);
});
test("Never use a matchup, an ambiguous destination, or the wrong server", () => {
  assert.equal(gameDayChat(guild, [chat])?.id, chat.id);
  assert.equal(gameDayChat(guild, [chat, chat]), undefined);
  assert.equal(
    gameDayChat(guild, [{ ...chat, name: "Game day chat Week 2" }]),
    undefined,
  );
  assert.equal(gameDayChat(guild, [{ ...chat, type: 11 }]), undefined);
  assert.equal(gameDayChat(chat.id, [chat]), undefined);
});
test("Protected trigger, read-only checks, no-match silence, exactly one upload and lost-reply reconciliation", async (t) => {
  const old = { ...process.env };
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    DISCORD_BOT_TOKEN: "fixture",
    DISCORD_APPLICATION_ID: "fixture",
  });
  t.after(() => {
    process.env = old;
  });
  const history: string[] = [];
  let writes = 0,
    lookups = 0,
    lose = false;
  let posted: { embeds: unknown[] } | undefined;
  const gallery = { guild, photos: [p] };
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, init: RequestInit = {}) => {
      const u = new URL(url),
        path = u.pathname;
      if (path.endsWith("/channels/" + PVP_PARENT_CHANNEL_ID)) {
        lookups++;
        return Response.json({ guild_id: guild, id: PVP_PARENT_CHANNEL_ID });
      }
      if (path.endsWith("/guilds/" + guild + "/channels"))
        return Response.json([chat]);
      if (path.includes("/bucket/")) return Response.json({ public: false });
      if (path.includes("/gallery/large/"))
        return new Response(new Blob(["fixture"], { type: "image/webp" }));
      if (path.includes("/object/list/")) {
        const prefix = JSON.parse(String(init.body)).prefix;
        const n = prefix.includes("daily-images") ? history.length : 1;
        return Response.json(
          n ? [{ name: String(n).padStart(12, "0") + ".json" }] : [],
        );
      }
      if (path.includes("/daily-images-v1/")) {
        if (init.method === "POST") {
          if (
            !path.endsWith(
              String(history.length + 1).padStart(12, "0") + ".json",
            )
          )
            return Response.json({}, { status: 409 });
          history.push(String(init.body));
          return Response.json({ Key: path });
        }
        return new Response(history.at(-1));
      }
      if (path.includes("/chatgpt-v1/")) return Response.json(gallery);
      if (path.endsWith("/channels/" + chat.id + "/messages")) {
        const receipt = {
          id: "123456789012345684",
          channel_id: chat.id,
          author: { id: "fixture" },
        };
        if (init.method === "POST") {
          writes++;
          const data = init.body as FormData;
          assert.ok(data.get("files[0]") instanceof Blob);
          posted = JSON.parse(String(data.get("payload_json")));
          if (lose) throw Error("Lost response");
          return Response.json(receipt);
        }
        return Response.json([{ ...receipt, embeds: posted?.embeds }]);
      }
      throw Error(path);
    },
  );
  assert.equal((await GET(new Request("https://example.invalid"))).status, 404);
  assert.equal(
    await dailyGallery(new Date("2026-12-23T22:00:00Z")),
    "no-anniversary",
  );
  assert.equal(
    await dailyGallery(new Date("2026-12-24T21:00:00Z")),
    "outside-window",
  );
  assert.equal(lookups, 0);
  assert.equal((await checkDailyGallery(adminDB(), now)).ready, true);
  assert.equal(writes, 0);
  await Promise.all([dailyGallery(now), dailyGallery(now)]);
  assert.equal(await dailyGallery(now), "already-sent");
  assert.equal(writes, 1);
  assert.equal(await galleryToday(adminDB(), [p], now), p.id);
  assert.equal(
    await galleryToday(adminDB(), [{ ...p, status: "hidden" }], now),
    undefined,
  );
  lose = true;
  const next = new Date("2027-12-24T22:00:00Z");
  await assert.rejects(dailyGallery(next));
  assert.equal(await dailyGallery(next), "reconciled");
  assert.equal(await dailyGallery(next), "already-sent");
  assert.equal(writes, 2);
});
