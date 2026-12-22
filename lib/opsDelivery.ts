import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { genesisRoom, weeklyRelease } from "./genesisRelease";
import { resolveIdentity } from "./coachAccess";
import { sendDiscordMessage } from "./discordSend";
import { audit, updateStore } from "./opsJournal";
import { latest, append } from "./genesisStore";
import { deadline } from "./rtaActions";
import type { SeasonData, SeasonPlayer } from "./season";
import {
  observe,
  statusCheck,
  type Observations,
  type Snapshot,
} from "./leagueOps";

const valid = (id: unknown): id is string =>
  typeof id === "string" && /^[1-9]\d{15,20}$/.test(id);
export async function recipients(
  db: SupabaseClient,
  room: SeasonData,
  players: SeasonPlayer[],
  owner: string,
) {
  const { data: members, error } = await db
    .from("season_participants")
    .select("user_id,player_name")
    .eq("season_id", genesisRoom);
  if (error || !members) throw Error();
  const { data: accounts, error: bad } = await db
    .from("discord_links")
    .select("user_id,discord_user_id")
    .in("user_id", [owner, ...members.map((m) => m.user_id)]);
  if (bad || !accounts) throw Error();
  const authLinks = new Map<string, string>();
  const missing = [
    ...new Set([
      owner,
      ...members
        .filter((m) => players.some((p) => p.name === m.player_name))
        .map((m) => m.user_id),
    ]),
  ].filter((id) => id && !accounts.some((a) => a.user_id === id));
  await Promise.all(
    missing.map(async (id) => {
      try {
        const { data } = await db.auth.admin.getUserById(id);
        if (!data.user || data.user.id !== id) return;
        const actor = await resolveIdentity(db, genesisRoom, data.user);
        if (actor.discord) authLinks.set(id, actor.discord);
      } catch {
        /* An uncertain identity must never be tagged. */
      }
    }),
  );
  const link = (id: string) => {
    const rows = accounts.filter((x) => x.user_id === id);
    if (!rows.length) {
      const oauth = authLinks.get(id);
      return oauth &&
        [...authLinks.values()].filter((v) => v === oauth).length === 1 &&
        !accounts.some((a) => a.discord_user_id === oauth)
        ? oauth
        : undefined;
    }
    const value = rows[0]?.discord_user_id;
    return rows.length === 1 &&
      valid(value) &&
      accounts.filter((x) => x.discord_user_id === value).length === 1
      ? value
      : undefined;
  };
  const targets = players.map((p) => {
    const matched = members.filter((m) => m.player_name === p.name);
    const uid = matched[0]?.user_id;
    const id =
      matched.length === 1 &&
      room.players.filter((c) => c.name === p.name).length === 1 &&
      members.filter((m) => m.user_id === uid).length === 1
        ? link(uid)
        : undefined;
    return { team: p.team!, id };
  });
  return { targets, owner: link(owner) };
}
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex").slice(0, 24);
export function targetedMessage(ids: string[], text: string, key: string) {
  if (!ids.length || !ids.every(valid) || new Set(ids).size !== ids.length)
    throw Error("Unverified recipients");
  return {
    content: ids.map((id) => "<@" + id + ">").join(" ") + "\n" + text,
    embeds: [],
    allowed_mentions: { parse: [], users: ids },
    nonce: digest(key),
    enforce_nonce: true,
  };
}
export function shift(room: SeasonData) {
  return "advance-" + room.seasonYear + "-" + room.currentWeek;
}
export type Alarm = {
  state: "enabled" | "off" | "sending" | "sent" | "check";
  at: string;
  owner: string;
};
export async function sweepOperations(
  db: SupabaseClient,
  room: SeasonData,
  snap: Snapshot,
  league: number,
  owner: string,
) {
  if (!weeklyRelease()) return;
  const check = statusCheck(room, snap, league);
  if (!check.valid) return;
  const time = Date.now();
  await updateStore<Observations>(
    db,
    "observations-" + room.seasonYear,
    (prior) => observe(room, check.gameReady, prior || {}, time, check.autoIds),
  );
  if (!check.ready) return;
  const path = shift(room);
  const { version, value } = await latest<Alarm>(db, path);
  if (value?.state !== "enabled" || owner !== value.owner) return;
  const { owner: id } = await recipients(db, room, [], owner);
  if (!id) return;
  const { data } = await db
    .from("seasons")
    .select("user_id,season_data,updated_at")
    .eq("id", genesisRoom)
    .single();
  if (
    !data ||
    owner !== data.user_id ||
    shift(data.season_data) !== path ||
    !statusCheck(data.season_data, snap, league).ready
  )
    return;
  const at = new Date().toISOString();
  if (!(await append(db, path, version, { ...value, state: "sending", at })))
    return;
  const msg =
    "Genesis · " +
    room.seasonYear +
    " · " +
    check.summary!.label +
    " is ready for commissioner review. All check-ins and finals verified. Run Pre-Advance Check before advancing on console. <https://genesiscfb.vercel.app/commissioner#weekly>";
  const result = await sendDiscordMessage(
    targetedMessage([id], msg, path),
  ).catch(() => ({ ok: false }));
  await append(db, path, version + 1, {
    ...value,
    state: result.ok ? "sent" : "check",
    at,
  });
  await audit(
    room,
    "Advance alert · " + (result.ok ? "sent" : "check Discord before retrying"),
    !result.ok,
  );
}
export function reminderMessage(room: SeasonData, ids: string[], key: string) {
  return targetedMessage(
    ids,
    "Genesis · " +
      room.seasonYear +
      " · RTA reminder. Please check in or request an extension. Advance · " +
      deadline(room) +
      "\n<https://genesiscfb.vercel.app/season/room/" +
      genesisRoom +
      ">",
    key,
  );
}
