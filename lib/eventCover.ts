import { teamColor } from "./cfbTeams";
import { schoolLogoId } from "./schoolLogos";

async function mark(team: string) {
  const id = schoolLogoId(team);
  if (!id) return;
  try {
    const r = await fetch(
      "https://a.espncdn.com/i/teamlogos/ncaa/500-dark/" + id + ".png",
      { redirect: "error", signal: AbortSignal.timeout(3200) },
    );
    if (!r.ok || !r.headers.get("content-type")?.startsWith("image/png"))
      return;
    const bytes = Buffer.from(await r.arrayBuffer());
    if (bytes.length < 2_000_000) return bytes;
  } catch {}
}
export async function eventCover(away: string, home: string, load = mark) {
  const { default: sharp } = await import("sharp");
  const sides = [away, home];
  const colors = sides.map((t) => teamColor(t) || "#354568");
  const background =
    Buffer.from(`<svg width="1200" height="480" xmlns="http://www.w3.org/2000/svg">
 <defs>
 <linearGradient id="shade" x2="0" y2="1"><stop stop-color="#050a17" stop-opacity=".15"/><stop offset="1" stop-color="#020616" stop-opacity=".85"/></linearGradient>
 <pattern id="field" width="60" height="26" patternUnits="userSpaceOnUse"><path d="M0 0V26M30 0V6" stroke="white" stroke-width="2" opacity=".13"/></pattern></defs>
 <rect width="1200" height="480" fill="${colors[1]}"/><path d="M0 0H654L546 480H0Z" fill="${colors[0]}"/>
 <path d="M0 0H1200V480H0Z" fill="url(#shade)"/><path d="M0 0H1200V480H0Z" fill="url(#field)"/>
 <path d="M654 0L546 480" stroke="#fff" stroke-width="3" opacity=".6"/>
 <path d="M517 174H713L683 306H487Z" fill="#0a1020" stroke="#ffffff" stroke-width="3"/>
 <g transform="translate(541 206) skewX(-12)" fill="white"><path d="M0 0H22L35 45L48 0H69L45 68H21Z"/><path d="M78 0H138V17H92V26H130L138 34V60L130 68H70V51H116V42H78L70 34V8Z"/></g>
 </svg>`);
  const layers = await Promise.all(
    sides.map(async (t, i) => {
      const logo = await load(t);
      const label = t
        .replace(/&/g, " and ")
        .replace(/[^a-zA-Z0-9 .'-]/g, " ")
        .trim()
        .toUpperCase();
      const fallback = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="230"><text x="200" y="140" font-family="sans-serif" font-weight="bold" font-size="${Math.min(82, 490 / label.length)}" text-anchor="middle" fill="white">${label}</text></svg>`,
      );
      const input = await sharp(logo || fallback, { limitInputPixels: 4000000 })
        .resize(380, 236, { fit: "contain", background: "#00000000" })
        .png()
        .toBuffer();
      return { input, left: i ? 720 : 100, top: 122 };
    }),
  );
  return (
    "data:image/jpeg;base64," +
    (
      await sharp(background).composite(layers).jpeg({ quality: 91 }).toBuffer()
    ).toString("base64")
  );
}
