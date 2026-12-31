import { createHash } from "node:crypto";
import type { SeasonData } from "./season";
import { latest, append, latestVersion, verifyVault, type adminDB } from "./genesisStore";
import { genesisRoom } from "./genesisRelease";
import { teamKey } from "./dynasty";
import { validId } from "./teamRoles";
export type DB = ReturnType<typeof adminDB>;
export type Seat = {
  player: number;
  team: string;
  uid: string;
  discord?: string;
};
export type Job = {
  player: number;
  team: string;
  account: string;
  link: string;
  old: string[];
  event?: string;
  role?: string;
  status: Status;
  retry?: number;
  attempts?: number;
};
export type Status =
  | "baseline"
  | "waiting"
  | "queued"
  | "assigned"
  | "mapping"
  | "permission"
  | "protected"
  | "hierarchy"
  | "missing"
  | "member"
  | "identity"
  | "retry"
  | "cleanup";
export const labels: Record<Status, string> = {
  baseline: "Existing coach · No changes",
  waiting: "Waiting for Discord link",
  queued: "Role sync queued",
  assigned: "Team role verified",
  mapping: "Check role mapping",
  permission: "Bot needs Manage Roles",
  protected: "Check role name and permissions",
  hierarchy: "Move the bot above the team role",
  missing: "New role needed · Created on sync",
  member: "Waiting for Discord server membership",
  identity: "Check account link",
  retry: "Discord sync will retry",
  cleanup: "New role assigned · Previous role needs review",
};
const folder = "team-roles/" + genesisRoom + "/v1";
export const roleVersion = (db: DB) => latestVersion(db, folder);
export async function tracker(db: DB) {
  await verifyVault(db);
  const { version, value } = await latest<Job[]>(db, folder);
  const jobs = value ?? [];
  return {
    version,
    jobs,
    save: (next: Job[]) => append(db, folder, version, next),
  };
}
const key = (id: string) =>
  createHash("sha256")
    .update(folder + "/" + id)
    .digest("hex");
export function seats(
  room: SeasonData,
  people: { user_id: string; player_name: string }[],
  links: { user_id: string; discord_user_id: string }[],
) {
  const result: Seat[] = [];
  for (const p of room.players) {
    if (
      !p.team ||
      room.players.filter(
        (x) =>
          x.name === p.name ||
          x.id === p.id ||
          teamKey(x.team || "") === teamKey(p.team),
      ).length !== 1
    )
      continue;
    const matches = people.filter((x) => x.player_name === p.name);
    const uid = matches[0]?.user_id;
    if (
      matches.length !== 1 ||
      !uid ||
      people.filter((x) => x.user_id === uid).length !== 1
    )
      continue;
    const rows = links.filter((x) => x.user_id === uid);
    const discord = rows[0]?.discord_user_id;
    if (
      rows.length &&
      (!validId(discord) ||
        rows.length !== 1 ||
        links.filter((x) => x.discord_user_id === discord).length !== 1)
    )
      continue;
    result.push({ player: p.id, team: p.team, uid, discord });
  }
  return result;
}
// This is a single derived roster for the scheduled worker only. The two
// tables have no reliable update timestamp. Compare their exact, narrow live
// columns on every run, including same-size account swaps and unlinks.
let mapped: { input: string; result: Seat[] } | undefined;
export async function scheduledSeats(db: DB, room: SeasonData) {
  const { data: people, error } = await db.from("season_participants")
    .select("u:user_id,n:player_name").eq("season_id", genesisRoom);
  if (error || !people?.length || people.some(p =>
    typeof p.u !== "string" || typeof p.n !== "string"))
    throw Error("Roster unavailable");
  const { data: links, error: problem } = await db.from("discord_links")
    .select("u:user_id,d:discord_user_id").in("user_id", people.map(p => p.u));
  if (problem || !links || links.some(p =>
    typeof p.u !== "string" || typeof p.d !== "string"))
    throw Error("Discord links unavailable");
  const input = createHash("sha256").update(JSON.stringify([
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    room.players.map(p => [p.id, p.name, p.team]), people, links,
  ])).digest("hex");
  if (mapped?.input !== input) {
    mapped = { input, result: seats(room,
      people.map(p => ({ user_id: p.u, player_name: p.n })),
      links.map(p => ({ user_id: p.u, discord_user_id: p.d })),
    ) };
  }
  return { input, claims: structuredClone(mapped.result) };
}

export async function readSeats(db: DB, room: SeasonData) {
  const { data: people, error } = await db
    .from("season_participants")
    .select("user_id,player_name")
    .eq("season_id", genesisRoom);
  if (error || !people?.length) throw Error();
  const { data: links, error: problem } = await db
    .from("discord_links")
    .select("user_id,discord_user_id")
    .in(
      "user_id",
      people.map((p) => p.user_id),
    );
  if (problem || !links) throw Error();
  return seats(room, people, links);
}
// On first launch, observe the existing roster without rewriting anyone's roles.
// Keep unfinished removals through rapid job changes or a Discord outage.
export function stage(
  room: SeasonData,
  s: Seat,
  previous: Job | undefined,
  first: boolean,
  manual = false,
): Job {
  const account = key(s.uid),
    link = s.discord ? key(s.discord) : "";
  const prior =
    previous?.account === account && previous.player === s.player
      ? previous
      : undefined;
  const event = room.coachEvents?.filter((e) => e.player === s.player).at(-1);
  const recent =
    event?.syncRole && event.to === s.team && event.action !== "delete"
      ? event
      : undefined;
  const role = room.discordTeamRoleIds?.[s.team];
  if (
    !manual &&
    prior &&
    prior.team === s.team &&
    prior.link === link &&
    prior.event === recent?.at &&
    prior.role === role
  )
    return prior;
  const old = new Set<string>();
  if (prior && (!prior.link || prior.link === link)) {
    prior.old.forEach((t) => old.add(t));
    old.add(prior.team);
  }
  if (
    recent?.action === "move" &&
    recent.from &&
    (!prior || prior.event !== recent.at)
  )
    old.add(recent.from);
  const baseline = first && !recent && !manual;
  return {
    player: s.player,
    team: s.team,
    account,
    link,
    role,
    event: recent?.at,
    old: [...old].filter((t) => teamKey(t) !== teamKey(s.team)),
    status: !link ? "waiting" : baseline ? "baseline" : "queued",
  };
}
