import { createHash } from "node:crypto";
import { syncInvites } from "./discordInvites";
import { announceRoles, discord } from "./roleAnnouncements";
import { genesisRoom } from "./genesisRelease";
import { adminDB } from "./genesisStore";
import { readSeats } from "./roleTracker";
import type { SeasonData } from "./season";
import { journal, saveJournal, type DB, type Journal } from "./discordJournal";
import {
  snowTime,
  day,
  server,
  gameDay,
  botId,
  validId,
  memberChanges,
  profiles,
  sample,
  comparePosts,
  publicEvent,
  recent,
  titles,
  type MemberRow,
  type EventRow,
  type Labels,
  type Settings,
  type Sample,
} from "./discordActivity";

export async function channels() {
  const list: { id: string; guild_id: string; name: string; type: number }[] =
    await discord("guilds/" + server + "/channels");
  return list
    .filter((r) => r.guild_id === server && r.type === 0 && validId(r.id))
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
export async function teamLabels(db: DB): Promise<Labels> {
  const { data, error } = await db
    .from("seasons")
    .select(
      "players:season_data->players,roles:season_data->discordTeamRoleIds",
    )
    .eq("id", genesisRoom)
    .single();
  if (error || !data || !Array.isArray(data.players))
    throw Error("Roster unavailable");
  const roles: Record<string, string> = {},
    teams: Record<string, string> = {};
  for (const [name, id] of Object.entries(data.roles ?? {}))
    if (validId(id)) roles[id] = name;
  for (const seat of await readSeats(db, {
    players: data.players,
  } as SeasonData))
    if (seat.discord) teams[seat.discord] = seat.team;
  return { roles, teams };
}
const path = "channels/" + gameDay + "/messages";
export async function deleted(p: Sample, request = fetch) {
  if (!validId(p.id)) throw Error("Invalid ID");
  const r = await request("https://discord.com/api/v10/" + path + "/" + p.id, {
    headers: { Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim() },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(3500),
  });
  if (r.ok) return false;
  if (r.status === 404 && (await r.json()).code === 10008) return true;
  throw Error("Message lookup unavailable");
}
async function messages(state: Journal, now: number, warnings: string[]) {
  const s = state.settings;
  if (!s.edit && !s.delete) {
    delete state.posts;
    return [];
  }
  const next = sample(await discord(path + "?limit=100"), now);
  if (next.limited)
    warnings.push("Message text unavailable. Check Message Content access.");
  const { events, missing } = comparePosts(state.posts || [], next, s, now);
  const retry: Sample[] = [];
  const checks = await Promise.allSettled(
    missing.slice(0, 5).map((p) => deleted(p)),
  );
  for (const [i, p] of missing.entries()) {
    const result = checks[i];
    if (!result || result.status === "rejected") retry.push(p);
    else if (result.value)
      events.push({
        kind: "delete",
        time: now,
        name: p.name,
        uid: p.uid,
        message: p.id,
        before: p.body,
      });
  }
  if (retry.length)
    warnings.push("Some missing messages still need confirmation.");
  state.posts = next.out.concat(retry).slice(0, 200);
  return events;
}
const denied =
  "Discord denied ban history. Grant Genesis Bot View Audit Log for private ban notices. Retrying every 15 minutes.";
const listPrefix = "list:";
export function compareBanList(
  previous: string | undefined,
  rows: { user: { id: string; username: string; bot?: boolean } }[],
) {
  if (
    !Array.isArray(rows) ||
    rows.length >= 1000 ||
    rows.some((r) => !validId(r.user?.id))
  )
    throw Error("Incomplete list");
  const old = previous?.startsWith(listPrefix)
    ? new Set(previous.slice(listPrefix.length).split(","))
    : undefined;
  const found: Record<string, string> = {};
  const ids: string[] = [];
  for (const { user } of rows) {
    if (user.bot) continue;
    ids.push(user.id);
    if (old && !old.has(user.id)) found[user.id] = user.username || user.id;
  }
  return { found, cursor: listPrefix + ids.sort().join(",") };
}
export async function readBans(state: Journal, request = discord) {
  const skip =
    !state.settings.ban && (!state.settings.leave || !state.settings.announce);
  if (skip) {
    delete state.bans;
    delete state.banRetry;
    state.banStatus = "disabled";
    return {};
  }
  const now = Date.now();
  // Older snapshots had no verified status. Check once on migration, then
  // distinguish a cached backoff from an actual denial by Discord.
  if (state.banStatus && (state.banRetry || 0) > now) {
    state.banStatus = "waiting";
    throw Error("Ban check pending");
  }
  delete state.banRetry;
  state.banStatus = "error";
  if (!state.bans?.startsWith(listPrefix)) {
    try {
      const result = await auditBans(state, request);
      state.banStatus = "audit";
      return result;
    } catch (e) {
      if (!(e instanceof Error && e.message === "Role check failed 403"))
        throw e;
    }
  }
  try {
    const result = compareBanList(
      state.bans,
      await request("guilds/" + server + "/bans?limit=1000"),
    );
    state.bans = result.cursor;
    state.banStatus = "list";
    return result.found;
  } catch (e) {
    if (e instanceof Error && e.message === "Role check failed 403") {
      state.banRetry = now + 900000;
      state.banStatus = "denied";
      if (state.bans?.startsWith(listPrefix)) delete state.bans;
      throw Error(denied);
    }
    throw e;
  }
}
async function auditBans(state: Journal, request: typeof discord) {
  const found: Record<string, string> = {};
  if (!state.settings.ban && !state.settings.leave) return found;
  const cursor = state.bans;
  const result: {
    audit_log_entries: { id: string; target_id: string; action_type: number }[];
    users: { id: string; username: string; bot?: boolean }[];
  } = await request(
    "guilds/" +
      server +
      "/audit-logs?action_type=22&limit=100" +
      (cursor && cursor !== "0" ? "&after=" + cursor : ""),
  );
  const entries = result.audit_log_entries;
  if (
    !Array.isArray(entries) ||
    entries.some(
      (a) => a.action_type !== 22 || !validId(a.id) || !validId(a.target_id),
    )
  )
    throw Error();
  let last = cursor || "0";
  for (const e of entries) {
    if (cursor && BigInt(e.id) > BigInt(cursor)) {
      const user = result.users.find((u) => u.id === e.target_id);
      if (!user?.bot) found[e.target_id] = user?.username || e.target_id;
    }
    if (BigInt(e.id) > BigInt(last)) last = e.id;
  }
  state.bans = last;
  return found;
}
const safe = (v?: string) =>
  (v || "")
    .replace(/[^\p{L}\p{N} ._'-]/gu, "")
    .replaceAll("_", "\\_")
    .slice(0, 100);
export function announcement(e: EventRow, s: Settings) {
  if (!publicEvent(e, s) || !validId(e.uid)) throw Error("Private event");
  const person = "<@" + e.uid + ">";
  const team = e.team ? " · " + safe(e.team) : "";
  const text =
    e.kind === "ban"
      ? (safe(e.name) || person) + " was banned from the server."
      : e.kind === "join"
      ? "Welcome to Genesis, " +
        person +
        "! Open your commissioner invite to claim a team.\n[League hub](https://genesiscfb.vercel.app/) · [Rules](https://genesiscfb.vercel.app/rules) · [Onboarding](https://genesiscfb.vercel.app/onboarding)"
      : e.kind === "leave"
        ? safe(e.name) + team + " left the server."
        : e.kind === "nick"
          ? person + " · " + safe(e.before) + " → " + safe(e.after)
          : person + " updated their avatar.";
  const nonce = createHash("sha256")
    .update(JSON.stringify([e.time, e.kind, e.uid]))
    .digest("hex")
    .slice(0, 20);
  const image = (url?: string) =>
    url?.startsWith("https://cdn.discordapp.com/") ? { url } : undefined;
  return {
    embeds: [
      {
        title: titles[e.kind],
        description: text,
        color: 0xf5d273,
        footer: { text: "Genesis Dynasty · " + nonce.slice(0, 10) },
        thumbnail: e.kind === "avatar"
          ? image(e.before)
          : e.kind === "join" || e.kind === "leave"
            ? image(e.thumbnail)
            : undefined,
        image: e.kind === "avatar" ? image(e.after) : undefined,
      },
    ],
    allowed_mentions: { parse: [] },
    flags: s.sound ? 0 : 4096,
    nonce,
    enforce_nonce: true,
  };
}
async function deliver(state: Journal) {
  const s = state.settings;
  const dest = await discord("channels/" + s.channel);
  if (dest.guild_id !== server || dest.id !== s.channel || dest.type !== 0)
    throw Error();
  for (const e of state.pending.slice(0, 4)) {
    const body = announcement(e, s);
    const sent = await discord("channels/" + s.channel + "/messages", body);
    if (sent.author?.id !== botId || sent.channel_id !== s.channel)
      throw Error();
    state.pending.shift();
  }
}
async function monitor(
  db: DB,
  state: Journal,
  version: number,
  rows: Promise<MemberRow[]>,
) {
  const now = Date.now(),
    warnings: string[] = [],
    s = state.settings;
  const previousBans = state.bans;
  const priorStatus = state.banStatus;
  const before = JSON.stringify([
    state.people,
    state.bans,
    state.banRetry,
    state.posts,
    state.warnings,
  ]);
  const [members, chat, bans] = await Promise.allSettled([
    rows.then(profiles),
    messages(state, now, warnings),
    readBans(state),
  ]);
  const events: EventRow[] = [];
  if (chat.status === "fulfilled") events.push(...chat.value);
  else {
    warnings.push(
      "Message check failed. Check View Channel and Read Message History.",
    );
    state.posts = state.posts?.filter((p) => snowTime(p.id) > now - day);
  }
  if (state.banStatus === "waiting" && state.banRetry) {
    const retry = new Date(state.banRetry).toLocaleTimeString("en-US", {
      timeZone: "America/New_York", hour: "numeric", minute: "2-digit",
    });
    warnings.push("Waiting to recheck View Audit Log around " + retry + " ET.");
  } else if (bans.status === "rejected")
    warnings.push(
      bans.reason?.message === denied
        ? denied
        : "Ban check could not be confirmed. Retrying next minute.",
    );
  if (members.status === "fulfilled") {
    const people = members.value;
    const changes = bans.status === "fulfilled" ? bans.value : {};
    if (
      state.people &&
      (JSON.stringify(state.people) !== JSON.stringify(people) ||
        Object.keys(changes).length)
    ) {
      const labels = await teamLabels(db).catch(() => {
        warnings.push("Team names unavailable.");
        return { teams: {}, roles: {} };
      });
      events.push(
        ...memberChanges(state.people, people, s, changes, labels, now),
      );
    }
    state.people = people;
  } else {
    warnings.push("Could not refresh the member list.");
    state.bans = previousBans;
  }
  state.events = recent([...events, ...state.events], now);
  // Only opted-in member notices may be sent. Never publish chat history.
  state.pending = [...state.pending, ...events].filter(
    (e) => publicEvent(e, s) && now - e.time < 240000,
  );
  state.warnings = warnings;
  if (
    !events.length &&
    priorStatus === state.banStatus &&
    !state.pending.length &&
    now - state.checked < 300000 &&
    before ===
      JSON.stringify([
        state.people,
        state.bans,
        state.banRetry,
        state.posts,
        warnings,
      ])
  )
    return;
  state.checked = now;
  let rev = await saveJournal(db, version, state);
  if (state.pending.length) {
    try {
      await deliver(state);
    } catch {
      warnings.push(
        "Announcement delivery failed. Check Send Messages and Embed Links.",
      );
    }
    rev = await saveJournal(db, rev, state);
  }
  if (priorStatus !== state.banStatus || !version || events.length || warnings.length || version % 10 === 0)
    console.info("Genesis Discord activity", {
      initialized: !version,
      events: events.length,
      issues: warnings.length,
      status: warnings,
      messageCheck: chat.status,
      memberCheck: members.status,
      banCheck: state.banStatus,
      revision: rev,
    });
}
export async function tick() {
  if (process.env.DISCORD_APPLICATION_ID?.trim() !== botId)
    throw Error("Wrong bot");
  const db = adminDB();
  const { state, version } = await journal(db);
  const rows: Promise<MemberRow[]> = discord(
    "guilds/" + server + "/members?limit=1000",
  );
  const [roles, activity, invites] = await Promise.allSettled([
    rows.then((data) => announceRoles(state.settings, data)),
    monitor(db, state, version, rows),
    syncInvites(),
  ]);
  if (invites.status === "rejected")
    console.warn("Genesis invite policy sync unavailable");
  if (activity.status === "rejected")
    console.warn("Genesis private activity will retry");
  if (roles.status === "rejected" || activity.status === "rejected")
    throw Error("Retry Discord tick");
  return roles.value;
}
