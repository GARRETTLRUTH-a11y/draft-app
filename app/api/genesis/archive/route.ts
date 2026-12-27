import { checkDeparture, publishDeparture } from "@/lib/coachDeparture";
import {
  prepareUploads,
  signCoachUploads,
  verifyUploads,
} from "@/lib/coachUploads";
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
  signOriginals,
  signFiles,
  signFilms,
} from "@/lib/historyDeskStore";
import type { SeasonData } from "@/lib/season";
import { thisWeek } from "@/lib/playerWeek";
import { cpuMatch } from "@/lib/autopilot";
import { createHash } from "node:crypto";
import { resolveIdentity } from "@/lib/coachAccess";
import type { Actor } from "@/lib/historyDesk";
import type { SupabaseClient } from "@supabase/supabase-js";

// Bind each role to both the verified league account and its original
// Discord identity. No display names, team assignments or client claims.
const pages = [
  {
    page: "season",
    account: "e6453a685876a7aaea1ceb0e9c57a16487da1feda305d77bb23c2ff15c28fa62",
    pair: "1674cf442ed2e936a11ca2967cb3cad0a9ee9e9bd9f421d1c12ae3f19d28302d",
  },
  {
    page: "hall",
    account: "91849c4e1e2a7252337d3366f5018779865e2b8c8853033f9d5cd098988050f1",
    pair: "4348f23c3ed02287aa31affa95fae9f7f23db9d89123cccc45c6f51bb0e6d27e",
  },
] as const;
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
async function managedPage(db: SupabaseClient, id: string) {
  const key = genesisRoom + "/history/" + id;
  const fingerprint = digest(key);
  const role = pages.find((r) => r.account === fingerprint);
  if (!role) return;
  const {
    data: { user },
    error,
  } = await db.auth.admin.getUserById(id);
  if (error || !user || user.id !== id) return;
  const { discord } = await resolveIdentity(db, genesisRoom, user);
  if (discord && digest(key + "/" + discord) === role.pair) return role.page;
}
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
    const actor: Actor = {
      id: access.userId,
      owner: access.owner,
      name: player?.name || "Commissioner",
    };
    const input = write ? await request.json().catch(() => null) : null;
    if (write && !input?.action)
      return reply({ error: "Missing action." }, 400);

    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    if (!actor.owner)
      actor.manages = await managedPage(db, actor.id).catch(() => undefined);
    if (
      write &&
      !actor.owner &&
      input.action !== "submit" &&
      (!actor.manages ||
        !["approve", "return", "publish"].includes(input.action))
    )
      return reply({ error: "You do not manage this archive." }, 403);
    let desk = await loadDesk(db);
    if (write && !actor.owner && input.action !== "submit") {
      const allowed =
        input.action === "publish"
          ? input.kind === actor.manages
          : Array.isArray(input.ids) &&
            input.ids.length === 1 &&
            desk.requests.some(
              (r) =>
                r.id === input.ids[0] &&
                r.status === "pending" &&
                r.kind === actor.manages,
            );
      if (!allowed)
        return reply({ error: "Review only submissions for your page." }, 403);
    }
    if (write && actor.owner && input.action === "prepareCoachUploads") {
      checkDeparture(actor, room, desk, input.key);
      return reply({
        tickets: await prepareUploads(db, input.key, input.types),
      });
    }
    if (write && actor.owner && input.action === "publishDeparture") {
      const next = publishDeparture(actor, room, desk, input);
      await verifyUploads(db, input.key, input.media);
      await saveDesk(db, next);
      await audit(room, "History · Coach Graveyard").catch(() => {});
      return reply({ published: true });
    }
    if (write) {
      if (input.action !== "submit" && desk.version !== input.version)
        throw new Changed("The inbox changed. Refresh and review again.");
      desk = apply(desk, actor, input);
      await saveDesk(db, desk);
      if (actor.owner) await audit(room, "History · " + input.action);
      else if (actor.manages && input.action !== "submit")
        await audit(
          room,
          "History · " +
            actor.manages +
            " · " +
            input.action +
            " · " +
            actor.name,
        ).catch(() => {});
    }
    const view = visible(desk, actor);
    // Retire the four image posts and detach the remaining joke image
    // from the member view. Preserve originals and future submissions.
    view.stories = view.stories
      .filter(
        (s) =>
          s.kind !== "season" ||
          ![
            "discord-1580269025219584162",
            "discord-1580267647667544188",
            "discord-1580267638528020540",
            "discord-1580267596400566365",
          ].includes(s.id),
      )
      .map((s) =>
        s.kind === "season" && s.id === "discord-1455989531038978305"
          ? { ...s, photos: [] }
          : s,
      );
    if (actor.owner) view.notices = weekly(room);
    await Promise.allSettled([
      signPhotos(db, view),
      signOriginals(db, view),
      signFiles(db, view),
      signFilms(db, view),
      signCoachUploads(db, view),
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
