import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { schoolRole, createSchoolRole, logoPng } from "../lib/schoolRoles";
import { CFB_TEAMS } from "../lib/cfbTeams";
import { schoolLogoId } from "../lib/schoolLogos";

test("every school has a logo source and a non-default Discord primary color", () => {
  for (const t of CFB_TEAMS) {
    const body = schoolRole(t.name);
    assert.ok(schoolLogoId(t.name), t.name);
    assert.equal(
      body.colors.primary_color,
      parseInt(t.color.slice(1), 16) || 1,
    );
    assert.equal(body.permissions, "0");
  }
  assert.equal(schoolRole("Baylor").colors.primary_color, 0x154734);
  assert.throws(() => schoolRole("Unknown"));
});
test("Discord icon is a transparent 64px PNG, with safe fallback on unsupported servers or invalid images", async (t) => {
  const pixels = Buffer.alloc(100 * 100 * 4, 255);
  for (let i = 3; i < 100 * 50 * 4; i += 4) pixels[i] = 0;
  const png = await sharp(pixels, {
    raw: { width: 100, height: 100, channels: 4 },
  })
    .png()
    .toBuffer();
  const opaque = await sharp(png).removeAlpha().png().toBuffer();
  assert.equal(await logoPng(opaque), undefined);
  let loads = 0,
    writes = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      assert.ok(url.startsWith("https://a.espncdn.com/i/teamlogos/ncaa/"));
      assert.equal(options.headers, undefined);
      loads++;
      return new Response(new Uint8Array(png), {
        headers: { "Content-Type": "image/png" },
      });
    },
  );
  await createSchoolRole("Baylor", false, async (body) => {
    assert.equal(body.icon, undefined);
    return Response.json({});
  });
  assert.equal(loads, 0);
  await createSchoolRole("Baylor", true, async (body) => {
    writes++;
    if (writes === 1) {
      assert.ok(body.icon?.startsWith("data:image/png;base64,"));
      const bytes = Buffer.from(body.icon!.split(",")[1], "base64");
      assert.ok(bytes.length < 256000);
      const info = await sharp(bytes).metadata();
      assert.equal(info.width, 64);
      assert.equal(info.height, 64);
      assert.equal(info.hasAlpha, true);
      return Response.json({ errors: { icon: {} } }, { status: 400 });
    }
    assert.equal(body.icon, undefined);
    assert.equal(body.colors.primary_color, 0x154734);
    return Response.json({});
  });
  assert.equal(writes, 2);
  await assert.rejects(() =>
    createSchoolRole("Baylor", true, async () => {
      writes++;
      throw Error("timeout");
    }),
  );
  assert.equal(writes, 3);
});
