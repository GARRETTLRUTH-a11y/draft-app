import { publishCoaches } from "@/lib/coachArchiveImport";
import { audit } from "@/lib/opsJournal";
import { pendingRuling } from "@/lib/rulings";
import { createClient } from "@supabase/supabase-js";
import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom } from "@/lib/genesisRelease";
import {
  apply,
  visible,
  Invalid,
  Changed,
  type WeeklyNotice,
} from "@/lib/historyDesk";
import {
  loadDesk,
  saveDesk,
  signPhotos,
  signFiles,
  signFilms,
} from "@/lib/historyDeskStore";
import type { SeasonData } from "@/lib/season";
import { thisWeek } from "@/lib/playerWeek";
import { cpuMatch } from "@/lib/autopilot";
const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
function weekly(room: SeasonData) {
  const notices: WeeklyNotice[] = [];
  const reviews = (room.genesisPicks?.matchups || []).filter(pendingRuling);
  if (reviews.length)
    notices.push({
      label: "Disconnects & replays",
      count: reviews.length,
      detail: reviews.map((m) => m.awayTeam + " at " + m.homeTeam).join(", "),
      url: "/commissioner#rulings",
    });
  const url = "/season/room/" + genesisRoom + "?view=commissioner";
  const requests = room.extensionRequests.filter(
    (r) => r.week === room.currentWeek && r.status === "pending",
  );
  if (requests.length)
    notices.push({
      label: "Extension requests",
      count: requests.length,
      url: "/commissioner#rta",
      detail: requests
        .map(
          (r) => room.players.find((p) => p.id === r.playerId)?.team || "Coach",
        )
        .join(" · "),
    });
  const games = (room.genesisPicks?.matchups || []).filter(
    (m) => thisWeek(room, m) && !cpuMatch(room, m) && !pendingRuling(m),
  );
  const open = games.filter(
    (m) => m.status === "open" && !m.scheduledKickoffAt,
  );
  const locked = games.filter((m) => m.status === "locked");
  for (const [label, rows] of [
    ["Kickoff not scheduled", open],
    ["Locked lines awaiting results", locked],
  ] as const) {
    if (rows.length)
      notices.push({
        label,
        count: rows.length,
        url: url + "#matchup-form",
        detail: rows.map((m) => m.awayTeam + " at " + m.homeTeam).join(" · "),
      });
  }
  const flagged = room.players.filter((p) => p.noResponse24h);
  if (flagged.length)
    notices.push({
      label: "No response for 24h+",
      count: flagged.length,
      url: "/commissioner#rta",
      detail: flagged.map((p) => p.team || p.name).join(" · "),
    });
  return notices;
}
async function handle(request: Request, write: boolean) {
  try {
    const access = await memberAccess(request);
    if (
      !access ||
      access.id !== genesisRoom ||
      !("season_data" in access.data) ||
      !access.data.season_data
    )
      return reply({ error: "Sign in to Genesis." }, 401);
    const room = access.data.season_data as SeasonData;
    const player = room.players.find(
      (p) =>
        p.team &&
        p.name.trim().toLowerCase() === access.playerName?.trim().toLowerCase(),
    );
    if (!player && !access.owner)
      return reply({ error: "Claim a team to use League History." }, 403);
    const actor = {
      id: access.userId,
      owner: access.owner,
      name: player?.name || "Commissioner",
    };
    const input = write ? await request.json().catch(() => null) : null;
    if (write && !input?.action)
      return reply({ error: "Missing action." }, 400);
    if (write && input.action !== "submit" && !actor.owner)
      return reply({ error: "Only the commissioner can review entries." }, 403);
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    let desk = await loadDesk(db);
    if (write) {
      if (input.action !== "submit" && desk.version !== input.version)
        throw new Changed("The inbox changed. Refresh and review again.");
      if (input.action === "publishCoaches" && actor.owner) {
        const next = publishCoaches(desk);
        const preview = visible(next, { id: "member", name: "", owner: false });
        await signFilms(db, preview);
        const film = preview.stories.find((s) => s.film)?.film;
        if (!film || !preview.films?.[film]?.url)
          throw new Invalid("Check the saved video before publishing.");
        desk = next;
      } else desk = apply(desk, actor, input);
      await saveDesk(db, desk);
      if (actor.owner) await audit(room, "History · " + input.action);
    }
    const view = visible(desk, actor);
    if (actor.owner) view.notices = weekly(room);
    await Promise.allSettled([
      signPhotos(db, view),
      signFiles(db, view),
      signFilms(db, view),
    ]);
    return reply(view);
  } catch (e) {
    if (e instanceof Invalid || e instanceof Changed)
      return reply({ error: e.message }, e instanceof Changed ? 409 : 400);
    return reply(
      {
        error: write
          ? "Save could not be verified. Check the inbox before retrying."
          : "Could not open the archive. Please refresh.",
      },
      503,
    );
  }
}
export const GET = (request: Request) => handle(request, false);
export const POST = (request: Request) => handle(request, true);
