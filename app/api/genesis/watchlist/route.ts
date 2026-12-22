import { createHash } from "node:crypto";
import { memberAccess } from "@/lib/memberAccess";
import { adminDB, latest, append } from "@/lib/genesisStore";
import type { SeasonData } from "@/lib/season";
const response = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private,no-store" },
  });
async function handle(request: Request, write: boolean) {
  try {
    const access = await memberAccess(request);
    if (!access || !("season_data" in access.data)) return response({}, 403);
    const room = access.data.season_data as SeasonData;
    const params = new URL(request.url).searchParams,
      school = params.get("school");
    if (
      !school ||
      Number(params.get("year")) !== room.seasonYear ||
      !room.players.some((p) => p.team === school)
    )
      return response({}, 400);
    const path =
      "targets/" +
      createHash("sha256")
        .update(
          JSON.stringify([access.id, access.userId, room.seasonYear, school]),
        )
        .digest("hex");
    const db = adminDB();
    const { version, value } = await latest<string[]>(db, path);
    if (!write) return response({ version, ids: value || [] });
    const input = await request.json();
    if (
      !input ||
      !Array.isArray(input.ids) ||
      input.ids.length > 500 ||
      !input.ids.every(
        (s: unknown) => typeof s === "string" && /^(tr|hs)\d{1,12}$/.test(s),
      )
    )
      return response({}, 400);
    if (
      input.version !== version ||
      !(await append(db, path, version, [...new Set(input.ids)]))
    )
      return response({}, 409);
    return response({ version: version + 1 });
  } catch {
    return response({}, 503);
  }
}
export const GET = (r: Request) => handle(r, false);
export const PUT = (r: Request) => handle(r, true);
