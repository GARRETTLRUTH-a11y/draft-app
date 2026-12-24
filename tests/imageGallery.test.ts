import { test } from "node:test";
import assert from "node:assert/strict";
import {
  editGallery,
  visibleImages,
  tags,
  type Gallery,
} from "../lib/imageGallery";
import {
  batch,
  imageChannel,
  validPhoto,
  syncGallery,
} from "../lib/gallerySync";
import { genesisRoom } from "../lib/genesisRelease";
import { PVP_PARENT_CHANNEL_ID } from "../lib/discordPvpThreads";
import { GET, PUT } from "../app/api/genesis/images/route";
import sharp from "sharp";
const guild = "123456789012345678";
const channel = {
  guild_id: guild,
  id: "123456789012345679",
  name: "🎨-chatgpt-imaging",
  type: 0,
};
const attachment = (id: string) => ({
  id,
  filename: "file.png",
  size: 343,
  url:
    "https://cdn.discordapp.com/attachments/" +
    channel.id +
    "/" +
    id +
    "/file.png?test=1",
});
const photo = attachment("123456789011234567");
const message = {
  id: "123456789012345680",
  channel_id: channel.id,
  timestamp: "2026-10-01T15:00:00Z",
  author: { username: "coach" },
  content: "Baylor rivalry 2029",
  attachments: [photo],
};
test("Require one dedicated channel, the right server and matching attachment URLs", () => {
  assert.equal(imageChannel([channel], guild)?.id, channel.id);
  assert.equal(imageChannel([channel, channel], guild), undefined);
  assert.equal(
    imageChannel([{ ...channel, name: "general" }], guild),
    undefined,
  );
  assert.equal(imageChannel([channel], channel.id), undefined);
  assert.ok(validPhoto(photo, channel.id));
  assert.ok(!validPhoto(photo, guild));
  assert.ok(
    !validPhoto(
      { ...photo, url: photo.url.replace(".com/", ".com.example/") },
      channel.id,
    ),
  );
  assert.throws(() => batch([message], guild, false));
  assert.equal(
    batch(
      [{ ...message, id: "123456789012345681" }, message],
      channel.id,
      true,
    )[0].id,
    message.id,
  );
  assert.deepEqual(tags("Baylor rivalry 2029"), {
    team: "Baylor",
    category: "Rivalries",
    season: "2029",
  });
});
test("Sync resumes, handles duplicate files and newer posts, and restricts pending and hidden images", async (t) => {
  const old = { ...process.env };
  Object.assign(process.env, {
    VERCEL_ENV: "production",
    VERCEL_GIT_COMMIT_REF: "main",
    GENESIS_RELEASE_MODE: "members",
    GENESIS_WEEK_PUBLISH: "enabled",
    GENESIS_ROOM_ID: genesisRoom,
    GENESIS_LEAGUE_ID: "1234",
    DYNASTY_API_KEY: "fixture",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture",
    DISCORD_CHANNEL_ID: "fixture",
    DISCORD_BOT_TOKEN: "fixture",
    DISCORD_APPLICATION_ID: "fixture",
    DISCORD_PUBLIC_KEY: "fixture",
    CRON_SECRET: "fixture",
  });
  t.after(() => {
    process.env = old;
  });
  const versions: string[] = [];
  const messages = [
    message,
    {
      ...message,
      id: "123456789012345678",
      attachments: [attachment("123456789011234566")],
    },
  ];
  const image = await sharp({
    create: { width: 30, height: 20, channels: 3, background: "green" },
  })
    .png()
    .toBuffer();
  let user = "member",
    signed = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, init: RequestInit = {}) => {
      const u = new URL(url),
        path = u.pathname;
      if (path.endsWith("/auth/v1/user")) return Response.json({ id: user });
      if (path.endsWith("/seasons"))
        return Response.json([
          {
            id: genesisRoom,
            user_id: "owner",
            season_data: { players: [{ name: "Test", team: "Baylor" }] },
          },
        ]);
      if (path.endsWith("/season_participants"))
        return Response.json([{ user_id: user, player_name: "Test" }]);
      if (path.endsWith("/channels/" + PVP_PARENT_CHANNEL_ID))
        return Response.json({ id: PVP_PARENT_CHANNEL_ID, guild_id: guild });
      if (path.endsWith("/channels")) return Response.json([channel]);
      if (path.endsWith("/messages"))
        return Response.json(
          messages.filter(
            (m) =>
              m.id > (u.searchParams.get("after") || "0") &&
              m.id < (u.searchParams.get("before") || "9"),
          ),
        );
      if (u.hostname === "cdn.discordapp.com") {
        assert.equal(init.headers, undefined);
        return new Response(new Uint8Array(image));
      }
      if (path.includes("/bucket/")) return Response.json({ public: false });
      if (path.includes("/object/list/"))
        return Response.json(
          versions.length
            ? [{ name: String(versions.length).padStart(12, "0") + ".json" }]
            : [],
        );
      if (path.includes("/object/genesis-league-desk/")) {
        if (init.method === "POST") {
          versions.push(String(init.body));
          return Response.json({ Key: path });
        }
        return new Response(versions.at(-1));
      }
      if (path.includes("/object/sign/")) {
        signed++;
        const keys = JSON.parse(String(init.body)).paths;
        return Response.json(
          keys
            ? keys.map((path: string) => ({ path, signedURL: "/test" }))
            : { signedURL: "/test" },
        );
      }
      if (path.includes("/object/genesis-history-library/"))
        return Response.json({ Key: path });
      throw Error("Unexpected request");
    },
  );
  const gallery = (): Gallery => JSON.parse(versions.at(-1)!);
  assert.equal((await syncGallery(1))?.complete, false);
  assert.equal((await syncGallery())?.complete, true);
  assert.equal(gallery().photos.length, 1);
  assert.equal(gallery().seen.length, 2);
  assert.equal(versions.length, 2);
  await syncGallery();
  assert.equal(versions.length, 2);
  const photo = gallery().photos[0];
  assert.equal(photo.status, "pending");
  assert.equal(photo.author, "coach");
  assert.equal(photo.width, 30);
  const url = "https://fixture.invalid/api/genesis/images";
  const req = (id?: string, edit?: object) =>
    new Request(url + (id ? "?image=" + id : ""), {
      headers: { authorization: "Bearer fixture" },
      ...(edit
        ? {
            method: "PUT",
            body: JSON.stringify({ revision: versions.length, edit }),
          }
        : {}),
    });
  assert.equal((await GET(new Request(url))).status, 401);
  assert.equal((await GET(req(photo.id))).status, 404);
  assert.equal((await PUT(req("", { action: "publishPending" }))).status, 403);
  assert.equal((await (await GET(req())).json()).photos.length, 0);
  assert.equal(signed, 0);
  user = "owner";
  const owner = await (await GET(req())).json();
  assert.ok(owner.urls[photo.id]);
  assert.equal((await PUT(req("", { action: "publishPending" }))).status, 200);
  user = "member";
  assert.equal((await GET(req(photo.id))).status, 200);
  const g = gallery();
  assert.equal(visibleImages(g, false).length, 1);
  assert.ok(editGallery(g, { ...photo, action: "review", status: "hidden" }));
  assert.ok(editGallery(g, { action: "publishPending" }));
  assert.equal(visibleImages(g, false).length, 0);
  assert.equal(visibleImages(g, true).length, 1);
  messages.unshift({
    ...message,
    id: "123456789012345682",
    attachments: [attachment("123456789011234562")],
  });
  await syncGallery();
  assert.equal(gallery().newest, messages[0].id);
  assert.equal(gallery().seen.length, 3);
});
