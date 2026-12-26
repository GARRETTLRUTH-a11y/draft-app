import { weeklyRoles } from "./weeklyRoles";
import type { Role } from "./teamRoles";
import { assigned, manage, rosterLinks } from "./coachAccess";
import { ReviewError, teamKey } from "./dynasty";
import { tickets } from "./pickLedger";
import type { SeasonData } from "./season";
import type { Patch } from "./roomPreview";
import { checksum } from "./launchBackup";
import { GENESIS_ROLE_ID, PVP_PARENT_CHANNEL_ID } from "./discordPvpThreads";

type Links = Awaited<ReturnType<typeof rosterLinks>>;
const snowflake = (s?: string) => !!s && /^[1-9]\d{15,20}$/.test(s);
export async function checkBot(
  env: NodeJS.ProcessEnv = process.env,
  request = fetch,
): Promise<{
  endpoint: boolean;
  roles: Set<string>;
  guildId?: string;
  weeklyRoles?: (room: SeasonData) => ReturnType<typeof weeklyRoles>;
  messageContent?: boolean;
} | null> {
  const token = env.DISCORD_BOT_TOKEN?.trim(),
    channel = env.DISCORD_CHANNEL_ID?.trim(),
    app = env.DISCORD_APPLICATION_ID?.trim();
  if (
    !token ||
    !snowflake(channel) ||
    !snowflake(app) ||
    token === env.GENESIS_TEST_DISCORD_BOT_TOKEN?.trim() ||
    app === "1584391599729934378"
  )
    return null;
  // Only read identity and routing metadata. No command registration or posts.
  const read = async (path: string) => {
    const r = await request("https://discord.com/api/v10" + path, {
      method: "GET",
      headers: { Authorization: "Bot " + token },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });
    if (!r.ok) throw Error("Check live bot access");
    return r.json();
  };
  try {
    const [bot, parent, room] = await Promise.all([
      read("/applications/@me"),
      read("/channels/" + PVP_PARENT_CHANNEL_ID),
      read("/channels/" + channel),
    ]);
    if (
      !snowflake(parent.guild_id) ||
      parent.guild_id === "1584385921405554800" ||
      parent.guild_id !== room.guild_id ||
      bot.id !== app ||
      !bot.verify_key ||
      bot.verify_key !== env.DISCORD_PUBLIC_KEY?.trim()
    )
      return null;
    const roles: Role[] = await read(
      "/guilds/" + parent.guild_id + "/roles",
    );
    if (!roles.some((r) => r.id === GENESIS_ROLE_ID)) return null;
    return {
      guildId: parent.guild_id,
      weeklyRoles: (room) => weeklyRoles(room, parent.guild_id, roles),
      messageContent: Boolean(bot.flags & ((1 << 18) | (1 << 19))),
      endpoint:
        bot.interactions_endpoint_url ===
        "https://cfb-draft.vercel.app/api/discord/interactions",
      roles: new Set(
        roles
          .filter((r) => !r.managed && r.id !== parent.guild_id)
          .map((r) => r.id),
      ),
    };
  } catch {
    return null;
  }
}

export function launchRoster(
  room: SeasonData,
  state: Patch,
  links: Links,
  bot: Awaited<ReturnType<typeof checkBot>>,
  etag: string | null,
) {
  const live = room.discordTeamRoleIds ?? {};
  const role = (team: string) => live[team] || state.previewRoles?.[team];
  const rows = room.players.map((p) => {
    const team = p.team || "",
      id = role(team);
    const link = links.find((l) => l.player === p.id);
    const verified =
      !!link?.discord && links.filter((l) => l.code === link.code).length === 1;
    const hasGrant = state.access?.some(
      (g) => g.player === p.id || g.code === link?.code,
    );
    const approved = !!link && assigned(room, state, link.code)?.id === p.id;
    const unique =
      !!team &&
      room.players.filter((q) => q.team === team || q.id === p.id).length === 1;
    const eligible =
      unique &&
      verified &&
      !hasGrant &&
      !state.showStaged &&
      state.season === room.seasonYear;
    const mapped = !!(
      id &&
      snowflake(id) &&
      room.players.filter((q) => q.team && role(q.team) === id).length === 1
    );
    const mapping = !mapped
      ? "Missing or duplicate"
      : bot && !bot.roles.has(id!)
        ? "Role absent"
        : live[team]
          ? "Original room"
          : "Preview only";
    const history = (room.genesisPicks?.matchups ?? []).some((g) =>
      tickets(g).some(
        (t) => !!t.team && !!team && teamKey(t.team) === teamKey(team),
      ),
    );
    return {
      player: p.id,
      team: team || "No team",
      name: p.name,
      mapping,
      history,
      source: link?.source ?? "Check participant",
      linked: verified,
      approved,
      eligible,
      access: approved
        ? verified
          ? "Approved"
          : "Season access"
        : hasGrant
          ? "Review grant"
          : "Pending",
    };
  });
  const revision = checksum(
    JSON.stringify([
      room.players,
      room.seasonYear,
      links,
      etag,
      state.version,
      state.access,
      state.showStaged,
    ]),
  );
  return { rows, revision };
}

// The owner must explicitly select existing matches. Never accept a code
// or a user ID from the request, replace a grant, or infer access from a role.
export function approveSelected(
  room: SeasonData,
  state: Patch,
  links: Links,
  etag: string | null,
  revision: unknown,
  selected: unknown,
) {
  const current = launchRoster(room, state, links, null, etag);
  if (
    current.revision !== revision ||
    !Array.isArray(selected) ||
    !selected.length ||
    selected.length > current.rows.length ||
    new Set(selected).size !== selected.length ||
    !selected.every(
      (id) =>
        Number.isSafeInteger(id) &&
        current.rows.some((r) => r.player === id && r.eligible),
    )
  )
    throw new ReviewError(
      "Roster changed or selection unavailable. Refresh and review again.",
    );
  let next = state;
  for (const player of selected)
    next = manage(
      room,
      next,
      player,
      links.find((l) => l.player === player)!.code,
    );
  return next;
}

// Season membership authorizes the web dashboard. A Discord command still
// requires its own verified link. Never infer one from an OAuth login or role.
export function memberRosterChecks(
  rows: ReturnType<typeof launchRoster>["rows"],
) {
  const unverified = rows.filter(
    (r) =>
      !["Season only", "Bot link", "Discord sign-in"].includes(r.source) ||
      (r.source !== "Season only" && !r.linked),
  );
  const invalid =
    !rows.length ||
    unverified.length > 0 ||
    new Set(rows.map((r) => r.player)).size !== rows.length ||
    new Set(rows.map((r) => teamKey(r.team))).size !== rows.length ||
    rows.some(
      (r) => !r.team || r.team === "No team" || r.mapping !== "Original room",
    );
  return {
    invalid,
    direct: rows.filter((r) => r.source === "Bot link" && r.linked).length,
    needsLink: rows.filter((r) => r.source !== "Bot link").map((r) => r.team),
  };
}
