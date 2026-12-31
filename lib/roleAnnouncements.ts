import { schoolLogoId } from "./schoolLogos";
import { defaults, type Settings, type MemberRow } from "./discordActivity";
import { createHash } from "node:crypto";
import {
  adminDB,
  append,
  latest,
  verifyVault,
  latestVersion,
} from "./genesisStore";
import { genesisRoom } from "./genesisRelease";

const guild = "1261783195687452712",
  channel = "1261783195687452714",
  bot = "1530043065606340759";
const folder = "member-role-notices/" + genesisRoom;
type Member = { user: { id: string; bot?: boolean }; roles: string[] };
type Role = { id: string; managed?: boolean; name?: string };
type Snapshot = Record<string, string[]>;
type Change = { id: string; added: string[]; removed: string[] };
type Notice = {
  key: string;
  description: string;
  channel?: string;
  move?: { from: number; to: number };
};
type State = { members: Snapshot; pending: Notice[] };
const valid = (id: string) => /^[1-9]\d{15,20}$/.test(id);
export function snapshot(members: Member[]) {
  if (!members.length || members.length >= 1000)
    throw Error("Incomplete member page");
  const people: Snapshot = {};
  for (const { user, roles } of members) {
    if (
      !valid(user.id) ||
      !Array.isArray(roles) ||
      !roles.every(valid) ||
      people[user.id]
    )
      throw Error("Invalid member data");
    if (!user.bot) people[user.id] = [...new Set(roles)].sort();
  }
  return Object.fromEntries(
    Object.entries(people).sort(([a], [b]) => a.localeCompare(b)),
  );
}
export function changes(before: Snapshot | null, now: Snapshot, roles: Role[]) {
  if (!before) return [];
  const allowed = new Set(
    roles.filter((r) => !r.managed && r.id !== guild).map((r) => r.id),
  );
  const result: Change[] = [];
  for (const [id, ids] of Object.entries(now)) {
    const old = before[id] || [];
    const added = ids.filter((i) => allowed.has(i) && !old.includes(i));
    const removed = old.filter((i) => allowed.has(i) && !ids.includes(i));
    if (added.length || removed.length) result.push({ id, added, removed });
  }
  return result;
}
export function notices(
  updates: Change[],
  version: number,
  roles: Role[] = [],
) {
  // Only decorate a single unambiguous school-to-school swap.
  const update = updates.length === 1 ? updates[0] : undefined;
  const logo = (ids?: string[]) =>
    ids?.length === 1
      ? schoolLogoId(roles.find((r) => r.id === ids[0])?.name || "")
      : undefined;
  const from = logo(update?.removed),
    to = logo(update?.added);
  const move = from && to && from !== to ? { from, to } : undefined;
  const lines: string[] = [];
  for (const { id, added, removed } of updates) {
    const list = (ids: string[]) => ids.map((i) => "<@&" + i + ">").join(" · ");
    const line = (label: string, ids: string[]) => {
      for (let i = 0; i < ids.length; i += 60)
        lines.push(
          "<@" + id + ">  **" + label + "**  " + list(ids.slice(i, i + 60)),
        );
    };
    if (added.length === 1 && removed.length === 1)
      lines.push("<@" + id + ">  " + list(removed) + "  →  " + list(added));
    else {
      line("Added", added);
      line("Removed", removed);
    }
  }
  const groups: string[] = [];
  for (const line of lines) {
    const i = groups.length - 1;
    if (i >= 0 && groups[i].length + line.length < 3500)
      groups[i] += "\n" + line;
    else groups.push(line);
  }
  return groups.map((description, i) => ({
    description,
    ...(move ? { move } : {}),
    key: createHash("sha256")
      .update(JSON.stringify([folder, version, i, description]))
      .digest("hex")
      .slice(0, 20),
  }));
}
export function payload(n: Notice) {
  return {
    embeds: [
      {
        title: n.move ? "Coaching change" : "Role update",
        ...(n.move
          ? {
              author: {
                name: "Previous school",
                icon_url:
                  "https://a.espncdn.com/i/teamlogos/ncaa/500/" +
                  n.move.from +
                  ".png",
              },
              thumbnail: {
                url:
                  "https://a.espncdn.com/i/teamlogos/ncaa/500/" +
                  n.move.to +
                  ".png",
              },
            }
          : {}),
        color: 0xf5d273,
        description: n.description,
        footer: { text: "Genesis Dynasty · " + n.key.slice(0, 10) },
      },
    ],
    allowed_mentions: { parse: [] },
    flags: 4096,
    nonce: n.key,
    enforce_nonce: true,
  };
}
export async function discord(path: string, body?: object) {
  const r = await fetch("https://discord.com/api/v10/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
  });
  if (!r.ok) throw Error("Role check failed " + r.status);
  return r.json();
}

async function publish(n: Notice, retry: boolean, s: Settings) {
  const messages = "channels/" + s.channel + "/messages";
  const body = payload(n);
  if (s.sound) body.flags = 0;
  if (retry) {
    const recent = await discord(messages + "?limit=100");
    if (
      recent.some(
        (m: {
          author: { id: string };
          embeds: { footer?: { text: string } }[];
        }) =>
          m.author.id === bot &&
          m.embeds.some((e) => e.footer?.text === body.embeds[0].footer.text),
      )
    )
      return;
  }
  const sent = await discord(messages, body);
  if (sent.channel_id !== s.channel || sent.author?.id !== bot)
    throw Error("Delivery unconfirmed");
}
// Skip storage entirely on unchanged warm ticks. A pending delivery is never cached.
let idle = "",
  idleRevision = 0;
export async function announceRoles(
  s: Settings = defaults,
  rows?: MemberRow[],
) {
  if (process.env.DISCORD_APPLICATION_ID?.trim() !== bot)
    throw Error("Wrong bot");
  const members = snapshot(
    rows ?? (await discord("guilds/" + guild + "/members?limit=1000")),
  );
  const fingerprint = JSON.stringify(members);
  const db = adminDB();
  if (
    fingerprint === idle &&
    (await latestVersion(db, folder)) === idleRevision
  )
    return { changed: false };
  idle = "";
  await verifyVault(db);
  const { version, value } = await latest<State>(db, folder);
  let rev = version;
  async function save(state: State) {
    if (!(await append(db, folder, rev, state)))
      throw Error("Role check raced");
    rev++;
  }
  async function drain(state: State, retry: boolean) {
    for (const n of state.pending.slice(0, 4)) {
      if (s.role && (n.channel ?? channel) === s.channel)
        await publish(n, retry, s);
      state = { ...state, pending: state.pending.slice(1) };
      await save(state);
    }
    return !state.pending.length;
  }
  if (value?.pending.length && !(await drain(value, true)))
    return { pending: true };
  if (!value) {
    await save({ members, pending: [] });
    return { initialized: true };
  }
  if (JSON.stringify(value.members) === fingerprint) {
    idle = fingerprint;
    idleRevision = rev;
    return { changed: false };
  }
  const dest = await discord("channels/" + s.channel);
  if (dest.guild_id !== guild || dest.type !== 0)
    throw Error("Check announcement channel");
  const roles: Role[] = await discord("guilds/" + guild + "/roles");
  if (!roles.some((r) => r.id === guild)) throw Error("Missing roles");
  const updates = changes(value.members, members, roles);
  const state = {
    members,
    pending: s.role
      ? notices(updates, rev, roles).map((n) => ({ ...n, channel: s.channel }))
      : [],
  };
  await save(state);
  if (await drain(state, false)) {
    idle = fingerprint;
    idleRevision = rev;
  }
  return { changes: updates.length };
}
