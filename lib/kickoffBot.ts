import { leagueOwner } from "./commishPvp";
import { confirmAgreement } from "./kickoff";
import { zones } from "./kickoffTime";
import { reactions } from "./kickoffReactions";
import {
  replyCandidate,
  kickoffAgreement,
  addressesKickoff,
} from "./kickoffReply";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GENESIS_ROLE_ID } from "./discordPvpThreads";
import type { GenesisPickMatchup as Game, SeasonData } from "./season";
import { append, latest } from "./genesisStore";
import {
  hintCooldown,
  hintDelay,
  vagueKickoff,
  kickoffHint,
} from "./kickoffHint";
import { genesisRoom } from "./genesisRelease";
import { teamKey } from "./dynasty";
import {
  eligibleMessage,
  readDiscord,
  snowflake,
  verifyThread,
  type Message,
} from "./pvpStream";
import { readWagerRoom, replace } from "./wagerStore";
import { patchMatch } from "./pvpWatch";
import {
  reactionVote,
  chooseZone,
  expire,
  kickoffCard,
  schedulable,
  senderConfirmation,
  suggest,
  vote,
  type Side,
} from "./kickoff";
import { parseKickoffChat, type KickoffTime } from "./kickoffTime";

function uniqueGame(room: SeasonData, thread: string) {
  const games =
    room.genesisPicks?.matchups.filter((m) => m.threadId === thread) ?? [];
  if (
    games.length !== 1 ||
    room.genesisPicks!.matchups.filter((m) => m.id === games[0].id).length !== 1
  )
    return;
  return games[0];
}
// A linked Genesis assignment wins over Discord roles. Never grant a
// commissioner both seats or infer a side from the order of tagged roles.
export async function coachSide(
  db: SupabaseClient,
  room: SeasonData,
  g: Game,
  guild: string,
  id: string,
  roles?: string[],
): Promise<Side | undefined> {
  if (!snowflake(id) || !snowflake(guild)) return;
  const names = [g.awayTeam, g.homeTeam];
  if (
    teamKey(names[0]) === teamKey(names[1]) ||
    names.some(
      (t) =>
        !teamKey(t) ||
        room.players.filter((p) => teamKey(p.team) === teamKey(t)).length !== 1,
    )
  )
    return;
  const { data: link, error } = await db
    .from("discord_links")
    .select("user_id")
    .eq("discord_user_id", id)
    .maybeSingle();
  if (error) throw Error("Link lookup unavailable");
  if (link) {
    const { data, error } = await db
      .from("season_participants")
      .select("player_name")
      .eq("season_id", genesisRoom)
      .eq("user_id", link.user_id)
      .maybeSingle();
    if (error) throw Error("Membership lookup unavailable");
    if (data) {
      const roster = room.players.filter(
        (p) =>
          p.name.trim().toLowerCase() ===
          data.player_name?.trim().toLowerCase(),
      );
      if (roster.length !== 1) return;
      const i = names.findIndex((t) => teamKey(t) === teamKey(roster[0].team));
      return i === 0 ? "away" : i === 1 ? "home" : undefined;
    }
  }
  if (!roles) {
    const member = await readDiscord("/guilds/" + guild + "/members/" + id);
    if (
      member.user?.id !== id ||
      member.user.bot ||
      !Array.isArray(member.roles)
    )
      return;
    roles = member.roles as string[];
  }
  const map = room.discordTeamRoleIds ?? {};
  const matches = Object.entries(map).filter(
    ([, r]) => snowflake(r) && roles!.includes(r),
  );
  if (matches.length !== 1 || matches[0][1] === GENESIS_ROLE_ID) return;
  const i = names.findIndex((s) => teamKey(s) === teamKey(matches[0][0]));
  return i === 0 ? "away" : i === 1 ? "home" : undefined;
}

async function publish(db: SupabaseClient, thread: string, gameId: string) {
  // The saved room is authoritative. A competing click can arrive while a
  // Discord edit is in flight. Re-render the winner if our version loses.
  let sent: string | undefined;
  let repair = false;
  for (let retry = 0; retry < 4; retry++) {
    const row = await readWagerRoom(db);
    if (!row) return false;
    const room = row.season_data;
    const g = uniqueGame(room, thread),
      p = g?.kickoffProposal;
    if (!g || g.id !== gameId || !p || (!p.dirty && !repair)) return true;
    if (
      p.status === "pending" &&
      (!schedulable(room, g, Date.now()) || Date.parse(p.at) <= Date.now())
    )
      return false;
    await verifyThread(g);
    const existing = p.messageId ?? sent;
    if (existing && !snowflake(existing)) return false;
    if (!existing && p.status !== "pending" && p.status !== "confirmed")
      return true;
    const response = await fetch(
      "https://discord.com/api/v10/channels/" +
        thread +
        "/messages" +
        (existing ? "/" + existing : ""),
      {
        method: existing ? "PATCH" : "POST",
        headers: {
          Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
          "Content-Type": "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(4500),
        body: JSON.stringify({
          ...kickoffCard(g),
          ...(!existing ? { nonce: "ko" + thread, enforce_nonce: true } : {}),
        }),
      },
    );
    if (!response.ok) return false;
    const body = await response.json();
    if (
      !snowflake(body.id) ||
      body.channel_id !== thread ||
      (existing && body.id !== existing)
    )
      return false;
    sent = body.id;
    const saved: Game = {
      ...g,
      kickoffProposal: { ...p, messageId: body.id, dirty: false },
    };
    if (p.status === "confirmed") saved.kickoffScheduleMessageId = body.id;
    if (
      p.status === "pending" &&
      !p.choices &&
      p.proposer &&
      !p.priorReactions
    ) {
      const reused = !!existing || (p.sourceId && p.sourceId !== p.id);
      saved.kickoffProposal!.priorReactions = reused
        ? (await reactions(saved, true))?.prior
        : [];
    }
    if (await replace(db, row, patchMatch(room, saved))) {
      if (p.status === "pending" && p.proposer && p.votes[p.proposer])
        console.info(
          "Genesis kickoff sender confirmed",
          g.awayTeam,
          "at",
          g.homeTeam,
          p.proposer,
        );
      return true;
    }
    repair = true;
  }
  return false;
}

// Older chat proposals kept the message ID but not the sender. Recover just
// the proposer's side on untouched cards, never finalize an old game here.
export async function recoverSender(
  db: SupabaseClient,
  room: SeasonData,
  g: Game,
  guild: string,
  messages: Message[],
  now: number,
) {
  const p = g.kickoffProposal;
  const since = g.watch?.kickoffSince;
  if (
    !p ||
    p.status !== "pending" ||
    p.choices ||
    p.proposer !== undefined ||
    p.last !== p.id ||
    Object.keys(p.votes).length ||
    !snowflake(p.id) ||
    !snowflake(g.threadId) ||
    !p.messageId ||
    since == null ||
    !(Date.parse(p.at) > now) ||
    !schedulable(room, g, now)
  )
    return g;
  const msg: Message | undefined =
    messages.find((m) => m.id === p.id) ??
    (
      await readDiscord(
        "/channels/" + g.threadId + "/messages?around=" + p.id + "&limit=1",
      )
    )[0];
  if (
    msg?.id === p.id &&
    !msg.edited_timestamp &&
    eligibleMessage(msg, g, since)
  ) {
    const time = parseKickoffChat(msg.content ?? "", Date.parse(msg.timestamp));
    if (time && !time.choices && time.at === p.at && time.zone === p.zone) {
      const user = msg.author!.id;
      const side = await coachSide(db, room, g, guild, user);
      if (side)
        return {
          ...g,
          kickoffProposal: {
            ...p,
            ...senderConfirmation(p.id, time, { user, side }),
            dirty: true,
          },
        };
    }
  }
  // A command or modal interaction ID is not a chat message. Leave those
  // cards on manual confirmation without probing Discord on every poll.
  return { ...g, kickoffProposal: { ...p, proposer: null } };
}

async function remindIfVague(
  db: SupabaseClient,
  g: Game,
  guild: string,
  candidates: Message[],
  now: number,
) {
  const since = Math.max(g.watch!.kickoffSince!, now - 300000);
  const msg = candidates.find(
    (m) =>
      !m.edited_timestamp &&
      eligibleMessage(m, g, since) &&
      vagueKickoff(m.content ?? "", Date.parse(m.timestamp)),
  );
  if (!msg || now - Date.parse(msg.timestamp) < hintDelay) return;
  const key = "kickoff-hints/" + g.threadId;
  const { version, value } = await latest<{ at: number }>(db, key);
  if (value && now - value.at < hintCooldown) return;
  const row = await readWagerRoom(db);
  const live = row && uniqueGame(row.season_data, g.threadId);
  if (
    !row ||
    !live ||
    live.id !== g.id ||
    live.awayTeam !== g.awayTeam ||
    live.homeTeam !== g.homeTeam ||
    live.scheduledKickoffAt ||
    live.watch?.stream ||
    live.kickoffProposal?.status === "pending" ||
    live.kickoffProposal?.dirty ||
    BigInt(live.kickoffProposal?.last ?? "0") >= BigInt(msg.id) ||
    !schedulable(row.season_data, live, Date.now())
  )
    return;
  if (!(await coachSide(db, row.season_data, live, guild, msg.author!.id)))
    return;
  // Claim before posting so overlapping scans and uncertain replies cannot
  // produce duplicates. Only the cooldown timestamp is retained.
  if (!(await append(db, key, version, { at: now }))) return;
  const response = await fetch(
    "https://discord.com/api/v10/channels/" + g.threadId + "/messages",
    {
      method: "POST",
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(kickoffHint(msg.id)),
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    },
  );
  if (!response.ok) throw Error("Kickoff reminder unavailable");
  const sent = await response.json();
  if (!snowflake(sent.id) || sent.channel_id !== g.threadId)
    throw Error("Kickoff reminder unconfirmed");
  console.info("Genesis kickoff reminder delivered");
}

export async function pollKickoff(
  db: SupabaseClient,
  room: SeasonData,
  g: Game,
  guild: string,
  messages: Message[],
  now: number,
) {
  if (uniqueGame(room, g.threadId)?.id !== g.id) return;
  const open = schedulable(room, g, now);
  let next = expire(g, open, now);
  if (open && !g.scheduledKickoffAt && g.watch?.kickoffSince != null) {
    const last = BigInt(g.kickoffProposal?.last ?? "0");
    const candidates = messages
      .filter(
        (m) =>
          snowflake(m.id) &&
          BigInt(m.id) > last &&
          Date.parse(m.timestamp) >= g.watch!.kickoffSince!,
      )
      .sort((a, b) => (BigInt(a.id) > BigInt(b.id) ? -1 : 1));
    const checked = new Map<string, Side | undefined>();
    for (const msg of candidates) {
      const time = parseKickoffChat(
        msg.content ?? "",
        Date.parse(msg.timestamp),
      );
      if (!time || Date.parse(time.at) <= now || !msg.author) continue;
      const id = msg.author.id;
      if (!checked.has(id)) {
        if (checked.size >= 6) break;
        checked.set(id, await coachSide(db, room, g, guild, id));
      }
      const side = checked.get(id);
      if (!side) continue;
      next = suggest(next, time, msg.id, now, false, { user: id, side });
      break;
    }
    if (next === g)
      next = await recoverSender(db, room, g, guild, messages, now);
    if (
      next === g &&
      !g.watch.stream &&
      !g.kickoffProposal?.dirty &&
      g.kickoffProposal?.status !== "pending" &&
      checked.size === 0
    )
      await remindIfVague(db, g, guild, candidates, now);
  }
  // Process a specific counteroffer first, including when both messages
  // arrived between ticks. Route the reply through the same vote as a click.
  const reply = open ? replyCandidate(next, messages, now) : undefined;
  const agreement =
    reply?.author && kickoffAgreement(reply.content ?? "") ? reply : undefined;
  const pending = next.kickoffProposal;
  const scan =
    open &&
    next === g &&
    !pending?.dirty &&
    !g.watch?.stream &&
    pending?.status === "pending" &&
    !pending.choices &&
    !!pending.messageId;
  if (next !== g || agreement || scan) {
    const row = await readWagerRoom(db);
    const live = row && uniqueGame(row.season_data, g.threadId);
    if (
      !row ||
      !live ||
      live.id !== g.id ||
      live.awayTeam !== g.awayTeam ||
      live.homeTeam !== g.homeTeam ||
      live.scheduledKickoffAt !== g.scheduledKickoffAt ||
      live.status !== g.status ||
      JSON.stringify(live.kickoffProposal) !== JSON.stringify(g.kickoffProposal)
    )
      return;
    const p = next.kickoffProposal;
    const merged = { ...live, kickoffProposal: p };
    let saved: Game = merged;
    if (p?.status === "pending") {
      if (
        !schedulable(row.season_data, live, Date.now()) ||
        live.watch?.stream ||
        Date.parse(p.at) <= Date.now()
      )
        return;
      if (agreement?.author) {
        const user = agreement.author.id;
        const side = await coachSide(db, row.season_data, live, guild, user);
        if (side && side !== p.proposer && !p.votes[side]) {
          const recent = await readDiscord(
            "/channels/" + g.threadId + "/messages?limit=25",
          );
          if (
            addressesKickoff(merged, agreement, recent) &&
            schedulable(row.season_data, live, Date.now())
          )
            saved = vote(
              merged,
              "confirm",
              user,
              side,
              p.id,
              agreement.id,
              Date.now(),
            );
        }
      }
      if (scan && saved === merged) {
        const found = await reactions(merged);
        if (found) {
          for (const user of found.users) {
            const side = await coachSide(
              db,
              row.season_data,
              merged,
              guild,
              user,
            );
            if (
              !side ||
              side === p.proposer ||
              !schedulable(row.season_data, live, Date.now())
            )
              continue;
            saved = reactionVote(merged, user, side, p.id, Date.now());
            if (saved !== merged) break;
          }
          if (
            saved === merged &&
            JSON.stringify(found.prior) !== JSON.stringify(p.priorReactions)
          )
            saved = {
              ...merged,
              kickoffProposal: { ...p, priorReactions: found.prior },
            };
        }
      }
    }
    if (next !== g || saved !== merged) {
      if (!(await replace(db, row, patchMatch(row.season_data, saved)))) return;
      next = saved;
    }
  }
  if (next.kickoffProposal?.dirty && !(await publish(db, g.threadId, g.id)))
    throw Error("Kickoff card pending");
}

type Input = {
  eventId: string;
  guild: string;
  thread: string;
  user: string;
  roles?: string[];
  message?: string;
  revision?: string;
  action: "agreed" | "confirm" | "decline" | "propose" | "zone";
  code?: string;
  time?: KickoffTime;
};
export async function handleKickoff(db: SupabaseClient, input: Input) {
  const { guild, thread, user, eventId, action, revision, time } = input;
  const old =
    "That proposal changed or expired. Use the latest kickoff card or /schedule.";
  if (![guild, thread, user, eventId].every(snowflake)) return old;
  for (let retry = 0; retry < 4; retry++) {
    const row = await readWagerRoom(db);
    if (!row) break;
    const room = row.season_data;
    const g = uniqueGame(room, thread);
    if (!g || !schedulable(room, g, Date.now()))
      return "Use an open Genesis PvP matchup in the current week.";
    const p = g.kickoffProposal;
    if (
      revision &&
      (!p ||
        p.id !== revision ||
        p.status !== "pending" ||
        !p.messageId ||
        p.messageId !== input.message ||
        Date.parse(p.at) <= Date.now())
    )
      return old;
    if (!revision && action !== "propose") return old;
    if ((await verifyThread(g)) !== guild) return old;
    const side = await coachSide(db, room, g, guild, user, input.roles);
    if (action === "agreed" || !side) {
      if (!(await leagueOwner(db, user)))
        return "Only the two coaches or linked Genesis commissioner can schedule.";
      const now = Date.now();
      if (!schedulable(room, g, now) || action === "decline") return old;
      let proposed = g;
      if (
        action === "zone" &&
        p?.choices &&
        input.code &&
        Object.hasOwn(p.choices, input.code) &&
        Object.hasOwn(zones, input.code)
      ) {
        proposed = suggest(
          g,
          { at: p.choices[input.code], zone: zones[input.code] },
          eventId,
          now,
          true,
        );
        if (proposed === g) return old;
      } else if (action === "propose") {
        if (!time || time.choices)
          return "Include the agreed time zone, for example 8 PM ET.";
        if (!p || p.status !== "pending" || p.choices || p.at !== time.at) {
          proposed = suggest(g, time, eventId, now, true);
          if (proposed === g) return old;
        }
      } else if (action !== "confirm" && action !== "agreed") return old;
      const agreed = confirmAgreement(proposed, eventId, now);
      if (agreed === proposed) return old;
      if (!(await replace(db, row, patchMatch(room, agreed)))) continue;
      const synced = await publish(db, thread, g.id).catch(() => false);
      return (
        "Commissioner confirmed the agreed kickoff." +
        (synced ? "" : " Card update pending.")
      );
    }
    const now = Date.now();
    if (!schedulable(room, g, now)) return old;
    if (action === "propose" && (!time || Date.parse(time.at) <= now))
      return "Choose one future time, for example tomorrow at 8:30 PM ET.";
    if (p?.choices && action === "confirm")
      return "The proposing coach needs to choose the time zone first.";
    const next =
      action === "zone"
        ? chooseZone(g, input.code ?? "", user, side, eventId, now)
        : action === "propose"
          ? suggest(g, time!, eventId, now, true, { user, side })
          : vote(g, action, user, side, revision!, eventId, now);
    if (next === g)
      return action === "zone"
        ? "Only the proposing coach can choose a future time zone option. If the time passed or is already scheduled, propose a different time."
        : action === "propose"
          ? "That time is already listed or the proposal changed."
          : action === "confirm"
            ? "That vote is already recorded. Each team gets one vote."
            : old;
    if (!(await replace(db, row, patchMatch(room, next)))) continue;
    const result =
      next.kickoffProposal!.status === "confirmed"
        ? "Both coaches confirmed. Kickoff is scheduled."
        : action === "zone"
          ? "Time zone selected. Your team is confirmed. Waiting for your opponent."
          : next.kickoffProposal!.choices && action === "propose"
            ? "Choose your time zone on the kickoff card."
            : action === "propose"
              ? "Time proposed. Your team is confirmed. Waiting for your opponent."
              : action === "decline"
                ? "Proposal declined. Use /schedule to offer a new time."
                : "Your team confirmed. Waiting for the other coach.";
    const synced = await publish(db, thread, g.id).catch(() => false);
    return (
      result +
      (synced ? "" : " The matchup card will refresh on the next check.")
    );
  }
  return "The matchup changed while saving. Please try again.";
}
