import { createHash } from "node:crypto";
import { IdleQueue, isScheduled } from "./scheduledReads";
import { createSchoolRole, iconSupport } from "./schoolRoles";
import { genesisRoom, weeklyRelease } from "./genesisRelease";
import { leagueServer } from "./leagueGuild";
import { readDiscord } from "./pvpStream";
import { readWagerRoom } from "./wagerStore";
import { resolveIdentity } from "./coachAccess";
import { CFB_TEAMS } from "./cfbTeams";
import {
  directory,
  lookup,
  validId,
  type Member,
  type Directory,
} from "./teamRoles";
import {
  roleVersion,
  scheduledSeats,
  readSeats,
  tracker,
  stage,
  type DB,
  type Seat,
  type Job,
  type Status,
  labels,
} from "./roleTracker";
import { saveSeason } from "./saveSeason";
import { teamKey } from "./dynasty";
import type { SeasonData } from "./season";

export async function loadDirectory() {
  const guild = await leagueServer(),
    id = process.env.DISCORD_APPLICATION_ID?.trim();
  if (!validId(guild) || !validId(id) || !weeklyRelease()) throw Error();
  const base = "/guilds/" + guild;
  const [roles, bot] = await Promise.all([
    readDiscord(base + "/roles"),
    readDiscord(base + "/members/" + id),
  ]);
  return directory(guild, roles, bot, id);
}
async function getMember(guild: string, id: string): Promise<Member | null> {
  if (!validId(guild) || !validId(id)) throw Error();
  const member = await readDiscord("/guilds/" + guild + "/members/" + id).catch(
    (e) => {
      if (e.message === "Discord read failed 404") return null;
      throw e;
    },
  );
  return parseMember(member, id);
}
function parseMember(member: Member | null, id: string) {
  if (!member || member.pending) return null;
  if (member.user?.id !== id || member.user.bot || !Array.isArray(member.roles))
    throw Error();
  return member;
}
// A full-roster check shares a Discord rate-limit bucket with bot lookups.
// Respect its reset time instead of treating a busy API as a missing role.
export function memberReader(
  wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
) {
  const deadline = Date.now() + 45000;
  let next = 0;
  return async (guild: string, id: string): Promise<Member | null> => {
    if (!validId(guild) || !validId(id)) throw Error();
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Math.max(next, Date.now()) > deadline)
        throw Error("Discord check deferred");
      const pause = next - Date.now();
      if (pause > 0) await wait(pause);
      const result = await fetch(
        "https://discord.com/api/v10/guilds/" + guild + "/members/" + id,
        {
          headers: {
            Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
          },
          signal: AbortSignal.timeout(4000),
          redirect: "error",
          cache: "no-store",
        },
      );
      if (result.status === 429) {
        const data = await result.json().catch(() => null);
        const retry = Number(
          result.headers.get("retry-after") ??
            data?.retry_after ??
            result.headers.get("x-ratelimit-reset-after") ??
            5,
        );
        next =
          Date.now() +
          (Number.isFinite(retry) && retry >= 0
            ? Math.ceil(1000 * retry)
            : 5000) +
          200;
        continue;
      }
      const reset = Number(result.headers.get("x-ratelimit-reset-after"));
      if (result.headers.get("x-ratelimit-remaining") === "0" && reset > 0)
        next = Date.now() + Math.ceil(1000 * reset) + 200;
      if (result.status === 404) return null;
      if (!result.ok) throw Error("Discord member unavailable");
      return parseMember(await result.json(), id);
    }
    throw Error("Discord check deferred");
  };
}
export async function editRole(
  guild: string,
  user: string,
  role: string,
  method: "PUT" | "DELETE",
) {
  if (!weeklyRelease() || ![guild, user, role].every(validId)) throw Error();
  const r = await fetch(
    "https://discord.com/api/v10/guilds/" +
      guild +
      "/members/" +
      user +
      "/roles/" +
      role,
    {
      method,
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        "X-Audit-Log-Reason": "Genesis%20verified%20team%20change",
      },
      signal: AbortSignal.timeout(3200),
      redirect: "error",
      cache: "no-store",
    },
  );
  if (r.status !== 204) throw Error(r.status === 403 ? "denied" : "retry");
}
async function ensureRole(guild: string, room: SeasonData, team: string) {
  const name = CFB_TEAMS.find((t) => t.name === team)?.name;
  if (!name || !weeklyRelease() || !validId(guild)) throw Error();
  // Check again for a concurrent role creation, rename or permission change.
  const latest = await loadDirectory();
  if (latest.guild !== guild || !latest.manage) throw Error();
  if (lookup(room, team, latest).issue !== "missing") return latest;
  const supported = await iconSupport(guild).catch(() => false);
  const res = await createSchoolRole(team, supported, (payload) =>
    fetch("https://discord.com/api/v10/guilds/" + guild + "/roles", {
      method: "POST",
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        "Content-Type": "application/json",
        "X-Audit-Log-Reason": "Genesis%20new%20team",
      },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    }),
  );
  if (!res.ok) throw Error(res.status === 403 ? "denied" : "retry");
  const created = await res.json();
  const refreshed = await loadDirectory();
  const match = lookup(room, team, refreshed);
  if (
    refreshed.guild !== guild ||
    !validId(created.id) ||
    !match.role ||
    match.role.id !== created.id ||
    match.role.permissions !== "0"
  )
    throw Error();
  return refreshed;
}
type Hooks = {
  create?: () => Promise<Directory>;
  current: () => Promise<boolean>;
  member: () => Promise<Member | null>;
  edit: (id: string, method: "PUT" | "DELETE") => Promise<void>;
};
// Role-specific requests preserve every unrelated role, including concurrent edits.
// A failed assignment must never leave the coach without their previous role.
export async function applyTeam(
  room: SeasonData,
  job: Job,
  d: Directory,
  io: Hooks,
): Promise<Status> {
  let target = lookup(room, job.team, d);
  let member = await io.member();
  if (!member) return "member";
  if (target.issue === "missing" && io.create) {
    if (!d.manage) return "permission";
    if (!(await io.current())) return "retry";
    const updated = await io.create();
    if (updated.guild !== d.guild) return "retry";
    Object.assign(d, updated);
    target = lookup(room, job.team, d);
  }
  if (!target.role) return target.issue;
  if (!member.roles.includes(target.role.id)) {
    if (target.issue) return target.issue;
    if (!(await io.current())) return "retry";
    await io.edit(target.role.id, "PUT");
    member = await io.member();
    if (!member?.roles.includes(target.role.id)) return "retry";
  }
  let unresolved = false;
  for (const old of job.old) {
    if (teamKey(old) === teamKey(job.team)) continue;
    const previous = lookup(room, old, d);
    if (!previous.role) {
      if (previous.issue !== "missing") unresolved = true;
      continue;
    }
    if (!member.roles.includes(previous.role.id)) continue;
    if (previous.issue || previous.role.id === target.role.id) {
      unresolved = true;
      continue;
    }
    if (!(await io.current())) return "retry";
    await io.edit(previous.role.id, "DELETE");
    member = await io.member();
    if (
      !member?.roles.includes(target.role.id) ||
      member.roles.includes(previous.role.id)
    )
      return "retry";
  }
  return unresolved ? "cleanup" : "assigned";
}

async function runJob(
  db: DB,
  seat: Seat,
  job: Job,
  room: SeasonData,
  d: Directory,
) {
  const discord = seat.discord!;
  const { data, error } = await db.auth.admin.getUserById(seat.uid);
  if (error || data.user?.id !== seat.uid || data.user.is_anonymous)
    return "identity" as const;
  const verified = await resolveIdentity(db, genesisRoom, data.user).catch(
    () => null,
  );
  if (verified?.discord !== discord) return "identity" as const;
  async function current() {
    const live = (await readWagerRoom(db))?.season_data;
    if (
      !live ||
      live.seasonYear !== room.seasonYear ||
      JSON.stringify(live.discordTeamRoleIds) !==
        JSON.stringify(room.discordTeamRoleIds)
    )
      return false;
    const next = (await readSeats(db, live)).find(
      (s) => s.player === seat.player,
    );
    return (
      next?.team === seat.team &&
      next.uid === seat.uid &&
      next.discord === discord
    );
  }
  const status = await applyTeam(room, job, d, {
    create: () => ensureRole(d.guild, room, job.team),
    current,
    member: () => getMember(d.guild, discord),
    edit: (id, method) => editRole(d.guild, discord, id, method),
  });
  // Reuse the same verified school role for game threads and future moves.
  if (
    (status === "assigned" || status === "cleanup") &&
    !room.discordTeamRoleIds?.[job.team]
  ) {
    const live = await readWagerRoom(db);
    if (!live || !(await current())) return "retry";
    const next = live.season_data,
      choice = lookup(next, job.team, d);
    if (!choice.role || next.discordTeamRoleIds?.[job.team]) return "retry";
    const map = { ...next.discordTeamRoleIds, [job.team]: choice.role.id };
    const saved = await saveSeason(
      db,
      genesisRoom,
      { ...next, discordTeamRoleIds: map },
      undefined,
      live.updated_at,
    );
    if (saved.error) return "retry";
    room.discordTeamRoleIds = map;
    job.role = choice.role.id;
  }
  return status;
}

export async function auditMembers(
  room: SeasonData,
  claims: Seat[],
  d: Directory,
  read = memberReader(),
) {
  const linked = claims.filter((s) => !!s.discord);
  const checks = new Map<number, string>();
  for (const s of linked) {
    const choice = lookup(room, s.team, d);
    const mapped = room.discordTeamRoleIds?.[s.team];
    const role =
      choice.role ??
      (mapped ? d.roles.find((r) => r.id === mapped) : undefined);
    if (!role) {
      checks.set(s.player, "Role not mapped");
      continue;
    }
    try {
      const member = await read(d.guild, s.discord!);
      checks.set(
        s.player,
        !member
          ? "Waiting for server membership"
          : member.roles.includes(role.id)
            ? "Role confirmed"
            : "Role missing on member",
      );
    } catch {
      checks.set(s.player, "Discord check unavailable");
    }
  }
  return checks;
}
export async function roleBoard(db: DB, room: SeasonData, audit = false) {
  const [book, claims, d] = await Promise.all([
    tracker(db),
    readSeats(db, room),
    loadDirectory().catch(() => null),
  ]);
  const [icons, checks] = await Promise.all([
    d ? iconSupport(d.guild).catch(() => null) : null,
    d && audit ? auditMembers(room, claims, d) : null,
  ]);
  const status = room.players.map((p) => {
    const s = claims.find((x) => x.player === p.id);
    if (!s) return { id: p.id, label: "Check website claim", linked: false };
    const job = stage(
      room,
      s,
      book.jobs.find((x) => x.player === s.player),
      !book.version,
    );
    const match = d ? lookup(room, s.team, d) : undefined;
    const issue = match?.issue;
    return {
      id: p.id,
      label: checks?.get(p.id) ?? labels[job.status],
      linked: !!s.discord,
      issue: match?.detail ?? (issue ? labels[issue] : undefined),
    };
  });
  return {
    status,
    manage: d?.manage ?? null,
    icons,
    audit: checks
      ? {
          confirmed: [...checks.values()].filter((v) => v === "Role confirmed")
            .length,
          unavailable: [...checks.values()].filter(
            (v) => v === "Discord check unavailable",
          ).length,
          linked: checks.size,
        }
      : null,
  };
}

const roles = new IdleQueue();

// Only the scheduled worker writes to Discord. Manual requests enqueue the
// current roster assignment, never accepting Discord or role IDs from the UI.
export async function processRoles(
  db: DB,
  manual?: { id: number; team: string; name: string },
) {
  if (!weeklyRelease()) throw Error();
  const room = (await readWagerRoom(db))?.season_data;
  if (!room) throw Error();
  // Claims and account repairs can change independently of the season row.
  // Always probe live mappings. Only skip a previously idle reconciliation.
  const sweep = !manual && isScheduled(db);
  const { input, claims } = sweep
    ? await scheduledSeats(db, room)
    : { input: "", claims: await readSeats(db, room) };
  const inputs = createHash("sha256").update(JSON.stringify([
    input, room.coachEvents, room.discordTeamRoleIds,
  ])).digest("hex");
  if (sweep && await roles.unchanged(inputs, () => roleVersion(db))) return true;
  const book = await tracker(db);
  const now = Date.now();
  if (
    manual &&
    (!room.players.some(
      (p) =>
        p.id === manual.id && p.team === manual.team && p.name === manual.name,
    ) ||
      !claims.some((s) => s.player === manual.id && s.discord))
  )
    return false;
  const next = book.jobs.filter(
    (j) =>
      room.players.some((p) => p.id === j.player) &&
      !claims.some((s) => s.player === j.player),
  );
  const due: { s: Seat; j: Job }[] = [];
  for (const s of claims) {
    const prior = book.jobs.find((j) => j.player === s.player);
    const j = stage(room, s, prior, !book.version, s.player === manual?.id);
    next.push(j);
    if (
      s.discord &&
      !["baseline", "waiting", "assigned"].includes(j.status) &&
      (!j.retry || j.retry <= now)
    )
      due.push({ s, j });
  }
  next.sort((a, b) => a.player - b.player);
  if (manual) return book.save(next);
  if (!due.length) {
    if (!book.version || JSON.stringify(next) !== JSON.stringify(book.jobs)) {
      if (!(await book.save(next))) return false;
      console.info("Genesis team roles initialized", next.length);
    } else if (sweep) {
      const retry = next.reduce((time, job) =>
        job.retry ? Math.min(time, job.retry) : time, Infinity);
      roles.idle(inputs, book.version, retry);
    }
    return true;
  }
  // Reserve the jobs before making any external changes. An interrupted worker
  // can retry after the lease and will recheck membership before each change.
  const work = due.slice(0, 3);
  for (const { j } of work) j.retry = now + 120000;
  if (!(await book.save(next))) return false;
  const d = await loadDirectory().catch(() => null);
  for (const { s, j } of work) {
    try {
      j.status = d ? await runJob(db, s, j, room, d) : "retry";
    } catch (e) {
      j.status =
        e instanceof Error && e.message === "denied" ? "permission" : "retry";
    }
    if (j.status === "assigned") {
      j.old = [];
      delete j.retry;
      delete j.attempts;
    } else {
      j.attempts = (j.attempts || 0) + 1;
      j.retry =
        Date.now() +
        Math.min(1800000, 60000 * 2 ** Math.min(5, j.attempts - 1));
    }
  }
  const fresh = await tracker(db);
  if (fresh.version !== book.version + 1 || !(await fresh.save(next)))
    return false;
  console.info(
    "Genesis team role results",
    work.map((x) => x.j.status).join(","),
  );
  return true;
}
