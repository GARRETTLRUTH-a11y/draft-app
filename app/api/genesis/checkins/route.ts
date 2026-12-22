import { audit } from "@/lib/opsJournal";
import { postReady } from "@/lib/readyNotice";
import { createClient } from "@supabase/supabase-js";
import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import { checkInBoard, editCheckIn } from "@/lib/commissionerRta";
import type { SeasonData } from "@/lib/season";
import { saveSeason } from "@/lib/saveSeason";

const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function board(request: Request, write: boolean) {
  try {
    const owner = await memberAccess(request);
    if (
      !owner?.owner ||
      owner.id !== genesisRoom ||
      !weeklyRelease() ||
      !("season_data" in owner.data) ||
      !owner.data.season_data
    )
      return reply({ error: "Sign in as the Genesis commissioner." }, 403);
    const room = owner.data.season_data as SeasonData;
    const version = owner.data.updated_at;
    if (!write) return reply(checkInBoard(room, version));
    const edit = await request.json().catch(() => null);
    const next = editCheckIn(room, version, edit);
    const conflict = () =>
      reply(
        {
          error:
            "The week, team or status changed. Review the refreshed board and try again.",
        },
        409,
      );
    if (!next) return conflict();
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const saved = await saveSeason(db, owner.id, next, undefined, version);
    if (!saved.data?.length || saved.error) return conflict();
    const notice =
      edit.field === "ready" && edit.enabled
        ? await postReady(db, next, edit.player)
        : undefined;
    await audit(
      next,
      edit.team +
        " · " +
        (
          {
            ready: "RTA",
            onVacation: "Away",
            noResponse24h: "No response",
          } as Record<string, string>
        )[edit.field] +
        " " +
        (edit.enabled ? "on" : "off"),
      notice === "pending",
    );
    return reply({ ...checkInBoard(next, saved.data[0].updated_at), notice });
  } catch {
    return reply(
      {
        error:
          "Could not verify check-ins. Refresh the board before trying again.",
      },
      503,
    );
  }
}
export const GET = (request: Request) => board(request, false);
export const PUT = (request: Request) => board(request, true);
