import {
  AccountError,
  manageAccount,
  repairCode,
} from "@/lib/accountManagement";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import { adminDB } from "@/lib/genesisStore";
import { memberAccess } from "@/lib/memberAccess";
import type { SeasonData } from "@/lib/season";
export const maxDuration = 60;
const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function POST(request: Request) {
  if (!weeklyRelease()) return reply({ error: "Unavailable" }, 404);
  const auth = request.headers.get("authorization");
  if (!auth || !/^Bearer \S+$/i.test(auth))
    return reply({ error: "Sign in again." }, 401);
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 2048
  )
    return reply({ error: "Invalid request." }, 400);
  const body = await request.text();
  const input =
    body.length <= 2048
      ? await Promise.resolve()
          .then(() => JSON.parse(body))
          .catch(() => null)
      : null;
  if (!input || typeof input.action !== "string")
    return reply({ error: "Invalid request." }, 400);
  try {
    if (input.action === "code") {
      const {
        data: { user },
        error,
      } = await adminDB().auth.getUser(auth.slice(7));
      if (error || !user || user.is_anonymous || !user.email_confirmed_at)
        return reply({ error: "Sign in with a verified account first." }, 401);
      return reply({ code: repairCode(user.id) });
    }
    const owner = await memberAccess(request);
    if (
      !owner?.owner ||
      owner.id !== genesisRoom ||
      !("season_data" in owner.data) ||
      !owner.data.season_data
    )
      return reply(
        { error: "Only the Genesis league owner can manage accounts." },
        403,
      );
    const room = owner.data.season_data as SeasonData;
    return reply(
      await manageAccount(
        adminDB(),
        { owner: owner.userId, players: room.players, year: room.seasonYear },
        input,
      ),
    );
  } catch (e) {
    return e instanceof AccountError
      ? reply({ error: e.message }, 409)
      : reply(
          { error: "Could not verify accounts. Refresh before trying again." },
          503,
        );
  }
}
