import { teamColor } from "./cfbTeams";
import { schoolLogoId } from "./schoolLogos";
import { readDiscord } from "./pvpStream";
import { validId } from "./teamRoles";

export function schoolRole(name: string) {
  // Use MU Gold for readable role mentions on Discord's dark theme.
  const color = name.toLowerCase() === "missouri" ? "#F1B82D" : teamColor(name);
  if (!color || !/^#[0-9a-f]{6}$/i.test(color))
    throw Error("Unknown school color");
  // Discord reserves zero for an uncolored role. Use the nearest blue-black.
  const primary_color = Number.parseInt(color.slice(1), 16) || 1;
  return {
    name,
    permissions: "0",
    mentionable: true,
    hoist: false,
    colors: { primary_color, secondary_color: null, tertiary_color: null },
  };
}
export async function iconSupport(guild: string) {
  if (!validId(guild)) throw Error();
  const server = await readDiscord("/guilds/" + guild);
  if (server.id !== guild || !Array.isArray(server.features)) throw Error();
  return server.features.includes("ROLE_ICONS") as boolean;
}
export async function logoPng(bytes: Buffer) {
  if (!bytes.length || bytes.length > 2_000_000) return;
  const { default: sharp } = await import("sharp");
  const source = sharp(bytes, { limitInputPixels: 4000000, failOn: "error" });
  const info = await source.metadata();
  if (info.format !== "png" || !info.hasAlpha) return;
  const pixels = await source
    .resize(64, 64, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer();
  let clear = 0,
    solid = 0;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] === 0) clear++;
    if (pixels[i] > 128) solid++;
  }
  if (clear < 32 || solid < 32) return;
  const png = await sharp(pixels, {
    raw: { width: 64, height: 64, channels: 4 },
  })
    .png()
    .toBuffer();
  if (png.length <= 256000)
    return "data:image/png;base64," + png.toString("base64");
}
// Only fetch the same NCAA marks used by the Genesis website. Do not send
// a Discord token to the logo host or accept an arbitrary user-provided URL.
export async function roleIcon(team: string) {
  const id = schoolLogoId(team);
  if (!id) return;
  for (const size of ["500-dark", "500"]) {
    try {
      const r = await fetch(
        "https://a.espncdn.com/i/teamlogos/ncaa/" + size + "/" + id + ".png",
        {
          redirect: "error",
          signal: AbortSignal.timeout(2600),
          cache: "no-store",
        },
      );
      if (
        !r.ok ||
        !r.headers.get("content-type")?.startsWith("image/png") ||
        Number(r.headers.get("content-length")) > 2_000_000
      )
        continue;
      const icon = await logoPng(Buffer.from(await r.arrayBuffer()));
      if (icon) return icon;
    } catch {
      /* The light version is also an official mark. */
    }
  }
}
export async function createSchoolRole(
  team: string,
  supported: boolean,
  send: (
    body: ReturnType<typeof schoolRole> & { icon?: string },
  ) => Promise<Response>,
) {
  const body = schoolRole(team);
  const icon = supported ? await roleIcon(team) : undefined;
  const res = await send({ ...body, ...(icon ? { icon } : {}) });
  // An explicit validation rejection has no side effects. Never repeat a
  // creation after a timeout or an ambiguous response.
  if (
    icon &&
    res.status === 400 &&
    (
      await res
        .clone()
        .json()
        .catch(() => null)
    )?.errors?.icon
  )
    return send(body);
  return res;
}
