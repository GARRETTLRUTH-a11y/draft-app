import { galleryToday } from "@/lib/galleryDaily";
import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom } from "@/lib/genesisRelease";
import { adminDB } from "@/lib/genesisStore";
import {
  galleryView,
  readGallery,
  writeGallery,
  photoKey,
  privateImages,
} from "@/lib/galleryStore";
import { editGallery, visibleImages } from "@/lib/imageGallery";
import type { SeasonData } from "@/lib/season";

const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function handle(request: Request, write: boolean) {
  try {
    const a = await memberAccess(request);
    if (
      !a ||
      a.id !== genesisRoom ||
      !("season_data" in a.data) ||
      !a.data.season_data
    )
      return reply({ error: "Sign in to Genesis." }, 401);
    const room = a.data.season_data as SeasonData;
    if (
      !a.owner &&
      (write ||
        !room.players.some(
          (p) =>
            p.team &&
            p.name.trim().toLowerCase() === a.playerName?.trim().toLowerCase(),
        ))
    )
      return reply({ error: "Genesis access required." }, 403);
    const db = adminDB();
    if (write) {
      const body = await request.json().catch(() => null);
      const { value, version } = await readGallery(db);
      if (!value || version !== body?.revision)
        return reply(
          { error: "The gallery changed. Refresh before saving." },
          409,
        );
      if (!editGallery(value, body.edit))
        return reply({ error: "Check the image and tags." }, 400);
      if (!(await writeGallery(db, version, value)))
        return reply({ error: "Refresh and retry your change." }, 409);
      return reply({ saved: true });
    }
    if (a.owner && new URL(request.url).searchParams.has("gameReview")) {
      const { latest } = await import("@/lib/genesisStore");
      const { gameDayChat } = await import("@/lib/galleryDaily");
      const guild = (await readGallery(db)).value?.guild;
      if (guild !== "1261783195687452712") return reply({}, 403);
      const res = await fetch(
        "https://discord.com/api/v10/guilds/" + guild + "/channels",
        {
          headers: {
            Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
          },
          redirect: "error",
          cache: "no-store",
        },
      );
      if (!res.ok) return reply({}, 503);
      const ch = gameDayChat(guild, await res.json());
      if (!ch) return reply({}, 404);
      type Inventory = {
        images: [
          string,
          string,
          number,
          number,
          number,
          number,
          string,
          string,
        ][];
      };
      const { value } = await latest<Inventory>(
        db,
        "media/game-day-scan/" + ch.id,
      );
      if (!value) return reply({}, 404);
      const items = value.images
        .map((row, i) => ({
          index: i,
          key: "gallery/game-review/" + row[1] + ".webp",
          proof: row[6],
          hash: row[7],
        }))
        .filter(
          (row) =>
            row.hash && ["name", "size", "hint", "meta"].includes(row.proof),
        );
      const store = await privateImages(db);
      const urls = new Map<string, string>();
      for (let i = 0; i < items.length; i += 100) {
        const batch = await store.createSignedUrls(
          items.slice(i, i + 100).map((x) => x.key),
          1200,
        );
        for (const file of batch.data || [])
          if (file.path && file.signedUrl) urls.set(file.path, file.signedUrl);
      }
      return reply({
        items: items.map((x) => ({
          index: x.index,
          proof: x.proof,
          url: urls.get(x.key),
        })),
      });
    }
    const id = new URL(request.url).searchParams.get("image");
    if (id !== null) {
      const g = (await readGallery(db)).value;
      if (!g || !visibleImages(g, a.owner).some((p) => p.id === id))
        return reply({}, 404);
      const store = await privateImages(db);
      const path = photoKey(id, true);
      const { data } = await store.createSignedUrl(path, 600);
      const download = await store.createSignedUrl(path, 600, {
        download: "Genesis-" + id.slice(0, 12) + ".webp",
      });
      if (!data || !download.data) throw Error();
      return reply({ url: data.signedUrl, download: download.data.signedUrl });
    }
    const view = await galleryView(db, a.owner);
    view.today = await galleryToday(db, view.photos).catch(() => undefined);
    return reply(view);
  } catch {
    return reply(
      { error: "The image archive is unavailable. Please retry." },
      503,
    );
  }
}
export const GET = (req: Request) => handle(req, false);
export const PUT = (req: Request) => handle(req, true);
