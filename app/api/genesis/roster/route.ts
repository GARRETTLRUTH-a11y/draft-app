import { departureFor } from "@/lib/coachDeparture";
import { processRoles, roleBoard } from "@/lib/roleSync";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { memberAccess } from "@/lib/memberAccess";
import { changeRoster, type Edit } from "@/lib/coachJobs";
import { ReviewError } from "@/lib/dynasty";
import { saveSeason } from "@/lib/saveSeason";
import type { SeasonData } from "@/lib/season";

export const maxDuration = 60;
const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function roster(req: Request, edit: boolean) {
  try {
    const owner = await memberAccess(req);
    if (
      !owner?.owner ||
      !("season_data" in owner.data) ||
      !owner.data.season_data
    )
      return reply(
        { error: "Only the Genesis commissioner can manage coaches." },
        403,
      );
    const room = owner.data.season_data as SeasonData;
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { data: people, error } = await db
      .from("season_participants")
      .select("id,user_id,player_name,role")
      .eq("season_id", owner.id)
      .order("id");
    if (error || !people) throw Error();
    const claims = (n: string) =>
      people.filter(
        (p) => p.player_name?.trim().toLowerCase() === n.trim().toLowerCase(),
      );
    const revision = createHash("sha256")
      .update(
        JSON.stringify([
          room.seasonYear,
          room.currentWeek,
          room.players.map((p) => [p.id, p.name, p.team]),
          room.coachEvents,
          people,
        ]),
      )
      .digest("hex");
    if (!edit)
      return reply({
        revision,
        discord: await roleBoard(
          db,
          room,
          new URL(req.url).searchParams.get("check") === "roles",
        ).catch(() => null),
        players: room.players.map(({ name, id, team }) => ({
          name,
          id,
          team,
          claimed: claims(name).length === 1,
          role: !!(team && room.discordTeamRoleIds?.[team]),
        })),
        history: room.coachEvents ?? [],
        departures: (room.coachEvents ?? [])
          .filter((e) => e.action === "delete")
          .map((e) => departureFor(room, e)),
      });
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
      return reply({}, 415);
    const body = await req.json().catch(() => null);
    if (body?.revision !== revision)
      return reply(
        { error: "Roster or week changed. Refresh and try again." },
        409,
      );
    if (body.edit?.action === "syncRole") {
      const player = room.players.find((p) => p.id === body.edit.id);
      if (
        !player?.team ||
        !(await processRoles(db, {
          id: player.id,
          name: player.name,
          team: player.team,
        }))
      )
        return reply(
          {
            error:
              "Check the Discord link and refresh the roster before retrying.",
          },
          409,
        );
      return reply({ ok: true });
    }
    const input = body.edit as Edit;
    const next = changeRoster(room, input);
    const event = next.coachEvents!.at(-1)!;
    const departure =
      input.action === "delete" ? departureFor(next, event) : undefined;
    const accounts = claims(event.name);
    if (accounts.length > 1 || (input.action === "add" && accounts.length))
      throw new ReviewError(
        "This name already has a claim. Check the season membership first.",
      );
    const account = accounts[0];
    if (input.action === "delete" && account?.role === "host")
      throw new ReviewError(
        "The host claim cannot be deleted from the coach list.",
      );
    const saved = await saveSeason(
      db,
      owner.id,
      next,
      undefined,
      owner.data.updated_at,
    );
    if (saved.error)
      return reply(
        {
          error:
            "The room changed or could not be saved. Refresh and try again.",
        },
        409,
      );
    if (input.action === "delete" && account) {
      const { error: failed } = await db
        .from("season_participants")
        .delete()
        .eq("season_id", owner.id)
        .eq("id", account.id)
        .eq("user_id", account.user_id)
        .eq("player_name", account.player_name)
        .select("id")
        .single();
      if (failed) {
        const rollback = await saveSeason(
          db,
          owner.id,
          room,
          undefined,
          saved.data![0].updated_at,
        );
        return reply(
          {
            error: rollback.error
              ? "The roster changed but claim release was not confirmed. Check membership before adding a replacement."
              : "Roster restored. Review the account claim and retry.",
          },
          409,
        );
      }
    }
    return reply({ ok: true, departure });
  } catch (e) {
    return reply(
      {
        error:
          e instanceof ReviewError
            ? e.message
            : "Could not verify the roster. Refresh before retrying.",
      },
      e instanceof ReviewError ? 422 : 503,
    );
  }
}
export function GET(request: Request) {
  return roster(request, false);
}
export function PUT(request: Request) {
  return roster(request, true);
}
