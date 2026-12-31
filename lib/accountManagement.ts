import { createHmac, timingSafeEqual } from "node:crypto";
import type { User } from "@supabase/supabase-js";
import type { SeasonPlayer } from "./season";
import { append, latest, vault, type adminDB } from "./genesisStore";
import { genesisRoom } from "./genesisRelease";
import { openLedger } from "./onboarding";

type DB = ReturnType<typeof adminDB>;
type Seat = {
  id: string;
  user_id: string;
  player_name: string;
  role: string;
  is_co_admin: boolean;
};
type Bot = {
  id: string;
  user_id: string;
  discord_user_id: string;
  discord_username: string;
  linked_at: string;
};
export type Repair = "move" | "sync" | "unlink";
type Entry = {
  time: number;
  by: string;
  coach: string;
  team: string;
  kind: Repair;
  source?: string;
  target?: string;
  before?: Bot;
  after?: string;
  used?: string;
  status: "pending" | "saved" | "failed";
};
type Context = { owner: string; players: SeasonPlayer[]; year: number };
const path = "account-repairs/" + genesisRoom + "/v1";
export class AccountError extends Error {}
function stop(message: string): never {
  throw new AccountError(message);
}
function sign(label: string, value: unknown) {
  const secret =
    process.env.GENESIS_CONTACT_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw Error();
  return createHmac("sha256", secret)
    .update(JSON.stringify([path, label, value]))
    .digest("base64url");
}
// A member can identify only their own authenticated login. This proof grants no access.
export function repairCode(uid: string, now = Date.now()) {
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(uid)) throw Error();
  const data = Buffer.alloc(20);
  Buffer.from(uid.replaceAll("-", ""), "hex").copy(data);
  data.writeUInt32BE(Math.floor(now / 1000), 16);
  const key = data.toString("base64url");
  return "GEN-" + key + sign("proof", key).slice(0, 22);
}
export function decodeCode(raw: unknown, now = Date.now()) {
  const bad =
    "Ask the coach for a fresh Genesis repair code. Codes last 10 minutes.";
  if (typeof raw !== "string" || !/^GEN-[\w-]{49}$/.test(raw.trim())) stop(bad);
  const token = raw.trim(),
    data = Buffer.from(token.slice(4, 31), "base64url");
  const uid = data
    .subarray(0, 16)
    .toString("hex")
    .replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
  const time = data.readUInt32BE(16) * 1000;
  if (
    time > now ||
    now - time >= 600000 ||
    !timingSafeEqual(Buffer.from(token), Buffer.from(repairCode(uid, time)))
  )
    stop(bad);
  return { uid, used: sign("redeem", token) };
}
export function profile(user: User | undefined) {
  const items = user?.identities ?? [];
  const names = Array.from(
    new Set([
      ...items.map((i) => i.provider),
      ...(user?.app_metadata.providers ?? []),
    ] as string[]),
  ).sort();
  const ids = items.filter((i) => i.provider === "discord"),
    d = ids[0];
  const discord =
    ids.length === 1 && d.user_id === user?.id && /^[1-9]\d{15,20}$/.test(d.id)
      ? d.id
      : undefined;
  const tag = discord
    ? String(
        d.identity_data?.preferred_username ||
          d.identity_data?.user_name ||
          discord,
      ).slice(0, 80)
    : undefined;
  const email = user?.email?.split("@");
  const masked =
    email?.length === 2
      ? email[0].slice(0, Math.min(2, Math.max(1, email[0].length - 1))) +
        "•••@" +
        email[1]
      : undefined;
  const methods = names.map((n) =>
    n === "email" ? "Email" : n === "discord" ? "Discord" : n,
  );
  return {
    methods,
    masked,
    tag,
    discord,
    invalid: names.includes("discord") && !discord,
    last: user?.last_sign_in_at,
    ref: user ? sign("label", user.id).slice(0, 7) : undefined,
  };
}
async function auth(db: DB, id: string) {
  const { data, error } = await db.auth.admin.getUserById(id);
  if (error?.status === 404) return;
  if (error || !data.user || data.user.id !== id) throw Error();
  return data.user;
}
async function journal(db: DB) {
  if ((await db.storage.getBucket(vault)).data?.public !== false) throw Error();
  const { version, value } = await latest<Entry[]>(db, path);
  return { version, log: value || [] };
}
const normal = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
export async function accounts(db: DB, ctx: Context) {
  const { owner, players } = ctx;
  const [{ data: rows, error }, audit] = await Promise.all([
    db
      .from("season_participants")
      .select("id,user_id,player_name,role,is_co_admin")
      .eq("season_id", genesisRoom),
    journal(db),
  ]);
  if (error || !rows || rows.length >= 1000) throw Error();
  const seats = rows as Seat[];
  const users = new Map<string, User | undefined>();
  const ids = [...new Set(seats.map((x) => x.user_id).filter(Boolean))];
  for (let n = 0; n < ids.length; n += 6)
    await Promise.all(
      ids.slice(n, n + 6).map(async (id) => {
        users.set(id, await auth(db, id));
      }),
    );
  const oauth = Array.from(users.values(), (u) => profile(u).discord).filter(
    Boolean,
  ) as string[];
  const fields = "id,user_id,discord_user_id,discord_username,linked_at";
  async function links(key: string, values: string[]) {
    if (!values.length) return [];
    const { data, error } = await db
      .from("discord_links")
      .select(fields)
      .in(key, values);
    if (error || !data || data.length >= 1000) throw Error();
    return data as Bot[];
  }
  const [bots, byDiscord] = await Promise.all([
    links("user_id", ids),
    links("discord_user_id", oauth),
  ]);
  const entries = players
    .filter((p) => p.team)
    .map((p) => {
      const matches = seats.filter(
        (s) => normal(s.player_name || "") === normal(p.name),
      );
      const seat = matches[0],
        uid = seat?.user_id,
        user = users.get(uid),
        info = profile(user);
      const linked = bots.filter((b) => b.user_id === uid),
        bot = linked[0];
      const taken = byDiscord.find(
        (b) => b.discord_user_id === info.discord && b.user_id !== uid,
      );
      const other = seats.find((s) => s.user_id === taken?.user_id);
      const ambiguous =
        !p.name.trim() ||
        players.filter(
          (q) =>
            q.id === p.id ||
            normal(q.name) === normal(p.name) ||
            q.team === p.team,
        ).length !== 1 ||
        matches.length > 1 ||
        linked.length > 1 ||
        (!!seat &&
          (!uid ||
            seat.player_name !== p.name ||
            seats.filter((x) => x.user_id === uid).length !== 1));
      const locked = ambiguous
        ? "Ambiguous roster entry. Check Coaches first."
        : uid === owner
          ? "Commissioner account"
          : seat && (seat.role !== "participant" || seat.is_co_admin !== false)
            ? "Protected staff account"
            : "";
      const problem = ambiguous
        ? "Check roster"
        : !seat
          ? "Unclaimed"
          : !user || user.is_anonymous
            ? "Check login"
            : info.invalid
              ? "Verify Discord"
              : taken
                ? other
                  ? "Also linked to " + other.player_name
                  : "Linked to another login"
                : bot && info.discord && info.discord !== bot.discord_user_id
                  ? "Discord mismatch"
                  : !bot
                    ? "Bot not linked"
                    : "";
      const row = {
        id: p.id,
        name: p.name,
        team: p.team!,
        locked,
        problem,
        ...info,
        bot: bot?.discord_username || bot?.discord_user_id,
        botId: bot?.discord_user_id,
        canSync:
          !!info.discord &&
          !other &&
          (!bot || (!taken && bot.discord_user_id !== info.discord)),
      };
      return { row, seat, bot, taken };
    });
  return {
    entries,
    seats,
    audit,
    view: {
      rows: entries.map((x) => x.row),
      history: audit.log
        .slice(0, 12)
        .map(({ time, coach, team, kind, status, source, target }) => ({
          time,
          coach,
          team,
          kind,
          status,
          from: source ? sign("label", source).slice(0, 7) : undefined,
          to: target ? sign("label", target).slice(0, 7) : undefined,
        })),
    },
  };
}
export type Board = Awaited<ReturnType<typeof accounts>>["view"];

// A bot link is global. Refuse to touch another league's account or a host.
async function checkScope(db: DB, id: string, current: boolean) {
  let q = db.from("season_participants").select("id").eq("user_id", id);
  if (current) q = q.neq("season_id", genesisRoom);
  const checks = await Promise.all([
    q.limit(1),
    db.from("seasons").select("id").eq("user_id", id).limit(1),
  ]);
  for (const { data, error } of checks) {
    if (error || !data) throw Error();
    if (data.length)
      stop(
        "This Discord link belongs to a host or another league member. Ask the coach to check their login.",
      );
  }
}
const changed = "The account changed. Refresh and review again.";
export async function manageAccount(
  db: DB,
  ctx: Context,
  input: Record<string, unknown>,
) {
  const { entries, seats, audit, view } = await accounts(db, ctx);
  if (input.action === "list") return view;
  if (input.action !== "preview" && input.action !== "apply")
    stop("Choose a repair.");
  const entry = entries.find((e) => e.row.id === input.player);
  if (!entry || entry.row.locked) stop("This seat cannot be changed here.");
  const { row, seat, bot, taken } = entry,
    kind = input.kind;
  if (kind !== "move" && kind !== "unlink" && kind !== "sync")
    stop("Choose a repair.");
  const { log, version } = audit;
  if (log[0]?.status === "pending" && Date.now() - log[0].time < 120000)
    stop("Another repair is being saved. Refresh shortly.");
  const event: Entry = {
    time: Date.now(),
    by: ctx.owner,
    coach: row.name,
    team: row.team,
    kind,
    source: seat?.user_id,
    before: bot,
    status: "pending",
  };
  let message = "",
    next = "",
    targetInfo;
  if (kind === "move") {
    const { uid, used } = decodeCode(input.code);
    if (log.some((e) => e.used === used))
      stop("This code was used. Ask for a new repair code.");
    if (uid === ctx.owner || seats.some((s) => s.user_id === uid))
      stop("That login already has league access. No team was replaced.");
    const user = await auth(db, uid);
    if (
      !user ||
      user.is_anonymous ||
      !user.email_confirmed_at ||
      Date.parse(user.banned_until || "") > Date.now()
    )
      stop("Use an active, confirmed account.");
    const info = profile(user);
    if (info.invalid || !info.methods.length)
      stop("Confirm the sign-in method first.");
    const { data: link, error } = await db
      .from("discord_links")
      .select("discord_user_id,discord_username")
      .eq("user_id", uid)
      .maybeSingle();
    if (error) throw Error();
    if (link && info.discord && info.discord !== link.discord_user_id)
      stop("The new login has conflicting Discord accounts.");
    if (info.discord && !link) {
      const { data: held, error: issue } = await db
        .from("discord_links")
        .select("user_id")
        .eq("discord_user_id", info.discord)
        .maybeSingle();
      if (issue) throw Error();
      if (held && held.user_id !== seat?.user_id)
        stop(
          "That Discord identity is linked to another login. Resolve it first.",
        );
    }
    if (bot && !link && !info.discord)
      stop(
        "For an email-only replacement, disconnect the old bot link first. The coach can then use /link with the new account.",
      );
    const { invites } = await openLedger(db);
    if (
      invites.some(
        (i) =>
          !i.joined &&
          !i.revoked &&
          (i.pending || i.expires > Date.now()) &&
          (i.user === uid ||
            (i.user === seat?.user_id && !!seat) ||
            i.pending?.player === row.id),
      )
    )
      stop("Resolve the active invitation in Invite New Player first.");
    event.target = uid;
    event.used = used;
    targetInfo = {
      ...info,
      bot: link?.discord_username || link?.discord_user_id,
      botId: link?.discord_user_id,
    };
    message =
      (seat
        ? "Replace login " + (row.masked || row.ref || "on file") + " with "
        : "Assign this seat to ") +
      (info.masked || "verified login") +
      " · " +
      info.methods.join(" + ") +
      " · " +
      info.ref +
      ". " +
      (seat ? "The previous login loses this league seat. " : "") +
      "Neither login is deleted." +
      (bot
        ? " The old bot link stays with the previous login until separately reconnected or removed."
        : "");
    next = link
      ? "The new login uses @" +
        targetInfo.bot +
        " (" +
        targetInfo.botId +
        ") for the bot."
      : info.discord
        ? "After saving, use Connect Discord on this coach to pair @" +
          info.tag +
          "."
        : "After saving, the coach should run /link in Discord.";
  } else {
    if (!seat || !seat.user_id) stop("Assign a website login first.");
    await checkScope(db, seat.user_id, true);
    if (kind === "unlink") {
      if (!bot) stop(changed);
      message =
        "Disconnect @" +
        row.bot +
        " (" +
        row.botId +
        ") from the bot. Website sign-in stays available.";
      next = row.discord
        ? "You can reconnect the verified Discord sign-in here."
        : "Have the coach run /link in Discord with the correct login.";
    } else {
      if (!row.canSync || !row.discord)
        stop("This login needs a verified, available Discord identity.");
      if (taken) {
        await checkScope(db, taken.user_id, false);
        event.before = taken;
      }
      event.after = row.discord;
      message =
        (taken
          ? "Move the bot link from an unused login to this coach"
          : bot
            ? "Replace @" + row.bot + " with the verified Discord sign-in"
            : "Connect the bot to the verified Discord sign-in") +
        " · @" +
        row.tag +
        " (" +
        row.discord +
        ").";
      next = "The coach keeps the same website login.";
    }
  }
  const snapshot = [
    ctx.year,
    ctx.owner,
    version,
    entry,
    kind,
    event.target,
    event.used,
    targetInfo,
  ];
  const proof = sign("review", snapshot);
  if (input.action === "preview") return { proof, message, next };
  if (input.proof !== proof) stop(changed);
  // Reserve a private journal revision before any change. Never retry a write.
  const history = [event, ...log];
  if (!(await append(db, path, version, history))) stop(changed);
  const table = "season_participants";
  const links = "discord_links";
  const oldLink = (b: Bot) => ({
    id: b.id,
    user_id: b.user_id,
    discord_user_id: b.discord_user_id,
    linked_at: b.linked_at,
  });
  const pair = {
    user_id: seat?.user_id,
    discord_user_id: row.discord,
    discord_username: row.tag,
    linked_at: new Date().toISOString(),
  };
  const query =
    kind === "move"
      ? seat
        ? db.from(table).update({ user_id: event.target }).match({
            id: seat.id,
            season_id: genesisRoom,
            user_id: seat.user_id,
            player_name: row.name,
            role: "participant",
            is_co_admin: false,
          })
        : db.from(table).insert({
            season_id: genesisRoom,
            user_id: event.target,
            player_name: row.name,
            role: "participant",
            is_co_admin: false,
          })
      : kind === "unlink"
        ? db.from(links).delete().match(oldLink(bot))
        : bot || taken
          ? db
              .from(links)
              .update(pair)
              .match(oldLink(bot || taken!))
          : db.from(links).insert(pair);
  const { data, error } = await query.select("id").maybeSingle();
  event.status = error || !data ? "failed" : "saved";
  if (!(await append(db, path, version + 1, history)))
    stop(
      "Check the current account before continuing. The repair log could not confirm the result.",
    );
  if (event.status !== "saved")
    stop(
      "Could not apply this repair. Refresh and check for another claim or link.",
    );
  return { saved: true, next };
}
