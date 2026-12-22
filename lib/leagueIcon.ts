import sharp from "sharp";
import { join } from "node:path";
export async function leagueIcon(size: number) {
  const png = await sharp(join(process.cwd(), "public/genesis-trophy.webp"))
    .resize(size, size, { fit: "cover", position: "center" })
    .png()
    .toBuffer();
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public,max-age=86400",
    },
  });
}
