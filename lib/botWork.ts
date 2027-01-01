import { resolveIdentity } from "./coachAccess";
import { createHash } from "node:crypto";
import { discord } from "./roleAnnouncements";
import { server, botId, validId, type MemberRow } from "./discordActivity";
import { genesisRoom, weeklyRelease } from "./genesisRelease";
import {
  type Config,
  type Options,
  type Person,
  type Snapshot,
  dueBrief,
  nickname,
} from "./botDesk";
import { casebook, config, once, deliveries, type DB } from "./botStore";
import { type SeasonData as Room } from "./season";
import { teamKey } from "./dynasty";
import { directory, lookup } from "./teamRoles";
import { applyTeam, editRole } from "./roleSync";
import { readSeats, stage, type Seat } from "./roleTracker";
import { directCoachMessage } from "./onboarding";
import { commissioner } from "./joinNotification";
import { eligibleMessage, verifyThread, type Message } from "./pvpStream";
import {
  review,
  briefing,
  weekName,
  openGames,
  newsItems,
  type Contact,
} from "./botLeague";
const path = "guilds/" + server;
type Member = MemberRow & { pending?: boolean };
export async function squad(db: DB) {
  const { data, error } = await db
    .from("seasons")
    .select(
      "players:season_data->players,discordTeamRoleIds:season_data->discordTeamRoleIds"
    )
    .eq("id", genesisRoom)
    .single();
  if (error || !data?.players) throw Error();
  return data as unknown as Room;
}
async function roster(room: Room, seats: Seat[], o: Options) {
  const [members, roles, guild]: [
    Member[],
    Parameters<typeof directory>[1],
    { id: string; owner_id: string }
  ] = (await Promise.all(
    ["/members?limit=1000", "/roles", ""].map((k) => discord(path + k))
  )) as [
    Member[],
    Parameters<typeof directory>[1],
    { id: string; owner_id: string }
  ];
  const me = members.find((m) => m.user.id === botId && m.user.bot);
  if (!me || guild.id !== server || members.length >= 1000) throw Error();
  const dir = directory(server, roles, me, botId);
  const permission = BigInt(dir.botPermissions || 0);
  const canManage = !!(permission & ((BigInt(1) << BigInt(27)) | BigInt(8)));
  const people: Person[] = room.players
    .filter((p) => p.team)
    .map((p) => {
      const team = p.team!,
        seat = seats.find((s) => s.player === p.id && s.team === team),
        id = seat?.discord || "";
      const m = members.find(
        (x) => x.user.id === id && !x.user.bot && !x.pending
      );
      const expected = nickname(team, p.name, o.style);
      const ranked =
        !!m &&
        roles.every((r) => !m.roles.includes(r.id) || r.position < dir.top);
      const canNick =
        !!expected && canManage && ranked && id !== guild.owner_id;
      const match = lookup(room, team, dir);
      const extra = Object.keys(room.discordTeamRoleIds || {}).filter((t) => {
        if (!m || teamKey(t) === teamKey(team)) return false;
        const old = lookup(room, t, dir);
        return (
          !!old.role &&
          !old.issue &&
          m.roles.includes(old.role.id) &&
          old.role.id === room.discordTeamRoleIds?.[t]
        );
      });
      const missing =
        m && match.role && !m.roles.includes(match.role.id)
          ? match.role.name
          : "";
      const issue = !id
        ? "No verified account link"
        : !m
        ? "Member unavailable"
        : !ranked || id === guild.owner_id
        ? "Protected by role order"
        : match.issue
        ? "Team role · " + match.issue
        : !canManage && m.nick !== expected
        ? "Needs Manage Nicknames"
        : "";
      return {
        id,
        name: p.name,
        team,
        expected,
        current: m?.nick || "",
        extra,
        missing,
        issue,
        canNick,
      };
    });
  return { people, dir };
}
async function enforce(db: DB, r: Room, seats: Seat[], cfg: Config) {
  const { people, dir } = await roster(r, seats, cfg.options);
  let changes = 0;
  for (const p of people) {
    const nick = cfg.options.nicknames && p.canNick && p.current !== p.expected;
    const role =
      cfg.options.roles &&
      (!p.issue || p.issue === "Needs Manage Nicknames") &&
      (p.extra.length || p.missing);
    if (!nick && !role) continue;
    const seat = seats.find((s) => s.discord === p.id && s.team === p.team);
    if (!seat || !validId(p.id)) continue;
    const auth = await db.auth.admin.getUserById(seat.uid);
    if (
      auth.error ||
      !auth.data.user ||
      auth.data.user.is_anonymous ||
      (await resolveIdentity(db, genesisRoom, auth.data.user)).discord !== p.id
    )
      continue;
    async function current() {
      const fresh = await squad(db);
      const links = await readSeats(db, fresh);
      return (
        (await config(db)).version === cfg.version &&
        JSON.stringify([fresh.players, fresh.discordTeamRoleIds]) ===
          JSON.stringify([r.players, r.discordTeamRoleIds]) &&
        links.some(
          (s) =>
            s.team === p.team &&
            s.player === seat!.player &&
            s.discord === p.id &&
            s.uid === seat!.uid
        )
      );
    }
    const member = async () => {
      const m: Member = await discord(path + "/members/" + p.id);
      if (
        m.user?.id !== p.id ||
        m.user.bot ||
        m.pending ||
        !Array.isArray(m.roles)
      )
        throw Error();
      return m;
    };
    if (role) {
      const status = await applyTeam(
        r,
        { ...stage(r, seat, undefined, false, true), old: p.extra },
        dir,
        {
          member,
          current,
          edit: (id, method) => editRole(server, p.id, id, method),
        }
      );
      if (status !== "assigned") throw Error("Verify role order");
    }
    if (nick && (await current())) {
      const response = await fetch(
        "https://discord.com/api/v10/" + path + "/members/" + p.id,
        {
          method: "PATCH",
          headers: {
            Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
            "Content-Type": "application/json",
            "X-Audit-Log-Reason": "Genesis%20verified%20coach%20nickname",
          },
          body: JSON.stringify({ nick: p.expected }),
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        }
      );
      if (!response.ok || (await member()).nick !== p.expected)
        throw Error("Check nickname access");
    }
    if (++changes >= 3) break;
  }
}
export async function snapshot(db: DB, r: Room, o: Options): Promise<Snapshot> {
  const [seats, c] = await Promise.all([readSeats(db, r), casebook(db)]);
  const { people } = await roster(r, seats, o);
  const reviews = await Promise.all(
    (o.evidence ? openGames(r) : []).map(async (g) => {
      const ids = [g.awayTeam, g.homeTeam].map(
        (t) => seats.find((s) => teamKey(t) === teamKey(s.team))?.discord
      );
      const events: Contact[] = [];
      let complete = false;
      try {
        if (
          !ids.every(validId) ||
          ids[0] === ids[1] ||
          (await verifyThread(g)) !== server
        )
          throw Error();
        const messages: Message[] = await discord(
          "channels/" + g.threadId + "/messages?limit=100"
        );
        complete = messages.length < 100;
        for (const msg of messages) {
          const side = ids.indexOf(msg.author?.id || "");
          if (side === -1 || !eligibleMessage(msg, g, Date.parse(g.createdAt)))
            continue;
          if (!msg.content || msg.edited_timestamp) complete = false;
          events.push({
            side,
            time: Date.parse(msg.timestamp),
            attempt:
              !!msg.content &&
              !msg.edited_timestamp &&
              /\b(available|availability|tomorrow|today|tonight|when|play|free|kickoff|schedule|time|morning|afternoon|evening|noon|after|before|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(:\d\d)?\s*(?:am|pm|et|est|ct|cst|pt|pst))\b/i.test(
                msg.content
              ),
          });
        }
      } catch {
        complete = false;
      }
      return review(r, g, events, complete, o.grace, Date.now());
    })
  );
  const issues = people.filter(
    (p) => p.issue || p.missing || p.extra.length || p.current !== p.expected
  );
  return {
    week: weekName(r),
    people,
    reviews,
    brief: briefing(
      r,
      reviews,
      c.tickets.filter((t) => !t.closed).length,
      issues.length
    ),
    headlines: newsItems(r, o)
      .slice(-4)
      .reverse()
      .map((x) => x.body),
  };
}
const nonce = (key: string) =>
  createHash("sha256")
    .update(genesisRoom + key)
    .digest("hex")
    .slice(0, 22);
async function dm(db: DB, body: string, key: string) {
  const { data, error } = await db
    .from("seasons")
    .select("user_id")
    .eq("id", genesisRoom)
    .single();
  if (error || !data?.user_id) throw Error();
  const uid = await commissioner(db, data.user_id);
  if (!validId(uid)) throw Error();
  await directCoachMessage(uid, {
    content: body,
    nonce: nonce(key),
    flags: 4096,
  });
}
// The durable outbox remains authoritative across workers. Avoid repeated
// reads for successful deliveries on the same warm worker.
const sentKeys = new Set<string>();
export async function runDesk(db: DB, room: Room, cfg: Config, now: number) {
  if (!weeklyRelease() || process.env.DISCORD_APPLICATION_ID?.trim() !== botId)
    return;
  const o = cfg.options;
  const due = dueBrief(now, o);
  const key = due && !sentKeys.has(due) ? due : "";
  const items =
    o.news && cfg.newsSince
      ? newsItems(room, o).filter(
          (x) =>
            !sentKeys.has(x.key) &&
            x.at >= cfg.newsSince &&
            x.at <= now &&
            now - x.at < 6 * 3600000
        )
      : [];
  const check =
    (o.nicknames || o.roles) && new Date(now).getUTCMinutes() % 10 === 0;
  if (!key && !items.length && !check) return;
  const history = key || items.length ? await deliveries(db) : [];
  for (const row of history) if (row.state === "sent") sentKeys.add(row.key);
  if (sentKeys.size > 500) sentKeys.clear();
  const needed = (k: string) =>
    !history.some(
      (x) => x.key === k && (x.state !== "failed" || now - x.at < 300000)
    );
  if (key && needed(key))
    await once(db, key, "Morning briefing", async () => {
      const view = await snapshot(db, room, o);
      await dm(db, view.brief, key);
    }).catch(() => console.warn("Genesis briefing pending"));
  for (const item of items.filter((i) => needed(i.key)).slice(0, 2)) {
    await once(db, item.key, item.title, async () => {
      const dest = await discord("channels/" + o.newsChannel);
      if (
        dest.guild_id !== server ||
        dest.id !== o.newsChannel ||
        dest.type !== 0
      )
        throw Error();
      const sent = await discord("channels/" + o.newsChannel + "/messages", {
        embeds: [
          {
            title: "Genesis · Breaking news",
            description: item.body,
            color: 0xf5d583,
          },
        ],
        allowed_mentions: { parse: [] },
        flags: 4096,
        nonce: nonce(item.key),
        enforce_nonce: true,
      });
      if (sent.author?.id !== botId || sent.channel_id !== dest.id)
        throw Error();
    }).catch(() => console.warn("Genesis headline pending"));
  }
  if (check) await enforce(db, room, await readSeats(db, room), cfg);
}
