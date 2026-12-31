export const gameDay = "1261783195687452714",
  server = "1261783195687452712",
  botId = "1530043065606340759";
export const titles = {
  join: "Member joined",
  leave: "Member left",
  nick: "Nickname changed",
  avatar: "Avatar changed",
  role: "Role update",
  ban: "Member banned",
  edit: "Message edited",
  delete: "Message deleted",
};
export type Kind = keyof typeof titles;
export type EventRow = {
  kind: Kind;
  time: number;
  name: string;
  uid: string;
  before?: string;
  after?: string;
  message?: string;
  thumbnail?: string;
  team?: string;
  vacancy?: boolean;
};
export const defaults = {
  role: true,
  join: true,
  leave: true,
  nick: true,
  avatar: true,
  ban: true,
  publicBan: false,
  edit: true,
  delete: true,
  announce: false,
  sound: false,
  channel: gameDay,
};
export type Settings = typeof defaults;
export type Report = {
  legacy?: { bots: string[]; kick: boolean; blocked: boolean } | null;
  settings: Settings;
  revision: number;
  channels: { id: string; name: string }[];
  events: EventRow[];
  checked: number;
  warnings: string[];
  reviews: string[];
};
export const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[1-9]\d{15,20}$/.test(id);
export function validSettings(v: unknown): v is Settings {
  if (!v || typeof v !== "object") return false;
  const a = v as Settings;
  return (
    Object.keys(a).length === Object.keys(defaults).length &&
    validId(a.channel) &&
    (Object.keys(defaults) as (keyof Settings)[]).every(
      (k) => typeof a[k] === typeof defaults[k],
    )
  );
}
export type Profile = {
  name: string;
  nick: string;
  avatar: string;
  roles: string[];
};
export type Profiles = Record<string, Profile>;
export type MemberRow = {
  user: {
    id: string;
    bot?: boolean;
    username?: string;
    avatar?: string | null;
  };
  nick?: string | null;
  avatar?: string | null;
  roles: string[];
};
export function profiles(rows: MemberRow[]): Profiles {
  if (!Array.isArray(rows) || !rows.length || rows.length >= 1000)
    throw Error("Incomplete membership");
  const result: Profiles = {};
  for (const { user, nick, avatar, roles } of rows) {
    if (user.bot) continue;
    if (
      !validId(user.id) ||
      result[user.id] ||
      !user.username ||
      !Array.isArray(roles) ||
      !roles.every(validId)
    )
      throw Error("Invalid member");
    const hash = avatar || user.avatar;
    result[user.id] = {
      name: user.username,
      nick: nick || "",
      avatar:
        hash && /^(a_)?[a-f0-9]{32}$/.test(hash)
          ? "https://cdn.discordapp.com/" +
            (avatar
              ? "guilds/" + server + "/users/" + user.id + "/avatars/"
              : "avatars/" + user.id + "/") +
            hash +
            ".png?size=128"
          : "",
      roles: [...roles].sort(),
    };
  }
  if (!Object.keys(result).length) throw Error("Empty membership");
  return result;
}
export type Sample = {
  id: string;
  uid: string;
  name: string;
  body: string;
  edited: string;
};
export type Post = {
  id: string;
  type: number;
  channel_id: string;
  webhook_id?: string;
  author: { id: string; username: string; bot?: boolean };
  edited_timestamp: string | null;
  content?: string;
  attachments?: unknown[];
};
export const day = 86400000;
export const snowTime = (id: string) =>
  Math.floor(Number(id) / 4194304) + 1420070400000;
export function sample(posts: Post[], now: number) {
  if (!Array.isArray(posts) || !posts.length || posts.length > 100)
    throw Error("History unavailable");
  const out: Sample[] = [];
  let oldest = "",
    hasText = false;
  for (const p of posts) {
    if (
      !validId(p.id) ||
      p.channel_id !== gameDay ||
      !validId(p.author.id) ||
      !p.author.username ||
      (oldest && BigInt(p.id) >= BigInt(oldest))
    )
      throw Error("Unexpected message page");
    oldest = p.id;
    if (
      p.webhook_id ||
      p.author.bot ||
      ![0, 19].includes(p.type) ||
      snowTime(p.id) < now - day
    )
      continue;
    if (p.content) hasText = true;
    const files = p.attachments?.length || 0;
    out.push({
      id: p.id,
      uid: p.author.id,
      name: p.author.username,
      body:
        (p.content || "").slice(0, 2000) +
          (files
            ? " [" + files + " attachment" + (files === 1 ? "" : "s") + "]"
            : "") || "[Text unavailable]",
      edited: p.edited_timestamp || "",
    });
  }
  return { out, oldest, limited: !!out.length && !hasText };
}
// Leaving the page is not a deletion. Check only missing IDs still inside it,
// then require Discord's specific Unknown Message response before logging.
export function comparePosts(
  old: Sample[],
  next: ReturnType<typeof sample>,
  s: Settings,
  now: number,
) {
  const events: EventRow[] = [],
    missing: Sample[] = [];
  const byId = new Map(next.out.map((m) => [m.id, m]));
  for (const p of old) {
    if (snowTime(p.id) < now - day) continue;
    const q = byId.get(p.id);
    if (!q) {
      if (s.delete && BigInt(p.id) >= BigInt(next.oldest)) missing.push(p);
    } else if (
      s.edit &&
      q.uid === p.uid &&
      q.edited &&
      q.edited !== p.edited &&
      (!p.edited || q.edited > p.edited)
    ) {
      events.push({
        kind: "edit",
        name: q.name,
        uid: q.uid,
        message: p.id,
        before: p.body,
        after: q.body,
        time: now,
      });
    }
  }
  return { events, missing };
}
export type Labels = {
  teams: Record<string, string>;
  roles: Record<string, string>;
};
export function memberChanges(
  old: Profiles | undefined,
  next: Profiles,
  s: Settings,
  bans: Record<string, string>,
  labels: Labels,
  time: number,
) {
  const events: EventRow[] = [];
  if (!old) return events;
  for (const uid of new Set([
    ...Object.keys(old),
    ...Object.keys(next),
    ...Object.keys(bans),
  ])) {
    const a = old[uid],
      b = next[uid],
      name = b?.name || a?.name || bans[uid];
    const team =
      labels.teams[uid] ||
      (b || a)?.roles.map((id) => labels.roles[id]).find(Boolean);
    const add = (kind: Kind, before?: string, after?: string) => {
      if (s[kind])
        events.push({
          kind,
          time,
          uid,
          name,
          team,
          ...(kind === "join" || kind === "leave"
            ? { thumbnail: (b || a)?.avatar || undefined }
            : {}),
          before,
          after,
          vacancy: (kind === "leave" || kind === "ban") && !!labels.teams[uid],
        });
    };
    if (bans[uid]) {
      add("ban");
      continue;
    }
    if (!b) {
      add("leave");
      continue;
    }
    if (!a) {
      add("join");
      continue;
    }
    if (a.nick !== b.nick) add("nick", a.nick || a.name, b.nick || b.name);
    if (a.avatar !== b.avatar) add("avatar", a.avatar, b.avatar);
    const removed = a.roles
      .filter((x) => !b.roles.includes(x))
      .map((x) => labels.roles[x])
      .filter(Boolean);
    const added = b.roles
      .filter((x) => !a.roles.includes(x))
      .map((x) => labels.roles[x])
      .filter(Boolean);
    if (removed.length || added.length)
      add("role", removed.join(", "), added.join(", "));
  }
  return events;
}
export function reviewNames(people: Profiles, labels: Labels) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return Object.entries(labels.teams).flatMap(([id, team]) => {
    const p = people[id];
    if (!p)
      return [
        team + " · Linked coach missing from Discord. Check for a vacancy.",
      ];
    if (!p.nick || !norm(p.nick).includes(norm(team)))
      return [
        team +
          " · Check nickname for " +
          p.name +
          " (" +
          (p.nick || "none") +
          ")",
      ];
    return [];
  });
}
export function publicEvent(e: EventRow, s: Settings) {
  return (
    s.announce &&
    s[e.kind] &&
    (["join", "leave", "nick", "avatar"].includes(e.kind) ||
      (e.kind === "ban" && s.publicBan === true))
  );
}
export function recent(events: EventRow[], now: number) {
  return events
    .filter((e) => e.time > now - 7 * day)
    .sort((a, b) => b.time - a.time)
    .slice(0, 200);
}
