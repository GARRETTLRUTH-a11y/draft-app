import { createHash } from "node:crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { SeasonData, SeasonPlayer } from "./season";
import type { Patch } from "./roomPreview";
import { ReviewError } from "./dynasty";

export type Grant = {
  player: number;
  name: string;
  team: string;
  code: string;
};
export type Identity = { code: string; discord?: string };
const validDiscord = (id: unknown): id is string =>
  typeof id === "string" && /^[1-9]\d{15,20}$/.test(id);

// A pairing code is a label, never a credential. Derive it again on every
// request using only server-verified identities and this room's namespace.
export function identity(
  room: string,
  uid: string,
  discord?: string,
): Identity {
  if (!uid || (discord !== undefined && !validDiscord(discord)))
    throw new ReviewError("Check the Discord link for this account.");
  const key = discord ? "discord/" + discord : "rta/" + uid;
  return {
    code: createHash("sha256")
      .update("genesis/coach/" + room + "/" + key)
      .digest("hex")
      .slice(0, 20)
      .toUpperCase(),
    discord,
  };
}
export function verifiedIdentity(
  room: string,
  user: Pick<User, "id" | "identities" | "is_anonymous">,
  linked?: string,
) {
  const oauth = user.identities?.filter((i) => i.provider === "discord") ?? [];
  if (
    user.is_anonymous ||
    oauth.length > 1 ||
    (oauth.length &&
      (!validDiscord(oauth[0].id) ||
        oauth[0].user_id !== user.id ||
        (linked && linked !== oauth[0].id)))
  )
    throw new ReviewError("Check your Discord link before continuing.");
  return identity(room, user.id, oauth[0]?.id ?? linked);
}
export async function resolveIdentity(
  admin: SupabaseClient,
  room: string,
  user: User,
) {
  const { data, error } = await admin
    .from("discord_links")
    .select("discord_user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error("Discord lookup failed");
  const verified = verifiedIdentity(room, user, data?.discord_user_id);
  if (!data && verified.discord) {
    // Existing email participants may already use Discord OAuth but never
    // used the old bot's /link command. Match their approved season account.
    const { data: legacy, error: lookupError } = await admin
      .from("discord_links")
      .select("user_id")
      .eq("discord_user_id", verified.discord)
      .maybeSingle();
    if (lookupError) throw Error("Discord lookup failed");
    if (!legacy)
      return { ...identity(room, user.id), discord: verified.discord };
  }
  return verified;
}
export async function rosterLinks(
  admin: SupabaseClient,
  id: string,
  room: SeasonData,
) {
  const { data: people, error } = await admin
    .from("season_participants")
    .select("user_id,player_name")
    .eq("season_id", id);
  if (error || !people?.length) return [];
  const { data: links, error: problem } = await admin
    .from("discord_links")
    .select("user_id,discord_user_id")
    .in(
      "user_id",
      people.map((p) => p.user_id),
    );
  if (problem) return [];
  return room.players.flatMap((p) => {
    const matches = people.filter((m) => m.player_name === p.name);
    if (
      matches.length !== 1 ||
      room.players.filter((m) => m.name === p.name).length !== 1
    )
      return [];
    const uid = matches[0].user_id;
    const discord = links?.find((l) => l.user_id === uid)?.discord_user_id;
    if (discord !== undefined && !validDiscord(discord)) return [];
    return [
      {
        player: p.id,
        code: identity(id, uid, discord).code,
        discord: !!discord,
      },
    ];
  });
}
export function fits(p: SeasonPlayer, g: Grant) {
  return (
    !!p.team && p.id === g.player && p.name === g.name && p.team === g.team
  );
}
export function assigned(room: SeasonData, state: Patch, code: string) {
  const matches = (state.access ?? []).filter((g) => g.code === code);
  if (matches.length !== 1 || state.season !== room.seasonYear) return;
  const grant = matches[0];
  const players = room.players.filter((p) => p.id === grant.player);
  if (
    players.length === 1 &&
    fits(players[0], grant) &&
    room.players.filter((p) => p.team === grant.team).length === 1
  )
    return players[0];
}
export function manage(
  room: SeasonData,
  state: Patch,
  player: number,
  code: string,
): Patch {
  const players = room.players.filter((p) => p.id === player),
    p = players[0];
  const access = (state.access ?? []).filter((g) => g.player !== player);
  if (code) {
    if (
      players.length !== 1 ||
      !p.team ||
      room.players.filter((q) => q.team === p.team).length !== 1 ||
      !/^[0-9A-F]{20}$/.test(code)
    )
      throw new ReviewError("Check the team and the 20-character coach code.");
    if (access.some((g) => g.code === code))
      throw new ReviewError(
        "This account already has a team. Remove that assignment first.",
      );
    access.push({ player, name: p.name, team: p.team, code });
  }
  return { ...state, access, version: state.version + 1 };
}

// Owner-only diagnostics. Check missing /link rows against the signed-in
// provider without turning a name match into permission to play.
export async function discordAudit(
  admin: SupabaseClient,
  id: string,
  room: SeasonData,
  p: Patch,
) {
  const links = await rosterLinks(admin, id, room);
  const missing = room.players.filter(
    (c) => !links.find((l) => l.player === c.id)?.discord,
  );
  const { data: participants } = missing.length
    ? await admin
        .from("season_participants")
        .select("user_id,player_name")
        .eq("season_id", id)
    : { data: [] };
  return Promise.all(
    room.players.map(async (c) => {
      const link = links.find((l) => l.player === c.id);
      let code = link?.discord ? link.code : undefined;
      if (link && !code) {
        const rows = participants?.filter((t) => t.player_name === c.name);
        if (rows?.length === 1) {
          try {
            const { data } = await admin.auth.admin.getUserById(
              rows[0].user_id,
            );
            if (!data.user || data.user.id !== rows[0].user_id)
              throw Error("Missing account");
            const account = await resolveIdentity(admin, id, data.user);
            if (account.discord)
              code = identity(id, data.user.id, account.discord).code;
          } catch {
            /* No verified fallback. */
          }
        }
      }
      return {
        team: c.team || c.name,
        linked: !!code,
        approved: !!code && assigned(room, p, code)?.id === c.id,
      };
    }),
  );
}
