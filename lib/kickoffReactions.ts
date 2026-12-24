import { createHash } from "node:crypto";
import type { GenesisPickMatchup as Game } from "./season";
import { type Proposal, senderConfirmation } from "./kickoff";
import { matchesTarget } from "./kickoffReply";
import { parseKickoffChat } from "./kickoffTime";
import {
  eligibleMessage,
  readDiscord,
  snowflake,
  type Message,
} from "./pvpStream";

type Reaction = {
  emoji: { id?: string | null; name: string | null };
  count: number;
  count_details?: { burst: number; normal: number };
};
type Target = Message & {
  reactions?: Reaction[];
  components?: { components?: { custom_id?: string }[] }[];
};
type Approval = { user: string; key: string };

export function approvalEmoji({ id, name }: Reaction["emoji"]) {
  if (!name) return;
  if (id) {
    if (!snowflake(id) || !/^\w{2,32}$/.test(name)) return;
    const alias = name.toLowerCase().replace(/_/g, "");
    if (
      /^(?:thumbs?up(?:(?:skin|tone|skintone)?[1-6])?|yes|checkmark|whitecheckmark|heavycheckmark|confirm(?:ed)?|approved|okhand|handshake|agree|agreed|soundsgood|thatworks|workforme|worksforme)$/.test(
        alias,
      )
    )
      return name + ":" + id;
  } else if (
    /^(?:👍|👌|✅|☑|✔|🆗|🤝|🫱🫲)$/u.test(
      name.replace(/[\uFE0F\u200D🏻-🏿]/gu, ""),
    )
  )
    return name;
}

function validSource(msg: Target, g: Game, p: Proposal) {
  if (msg.id === p.id) return matchesTarget(msg, g, p);
  if (
    msg.id !== p.sourceId ||
    !p.proposer ||
    msg.edited_timestamp ||
    !eligibleMessage(msg, g, g.watch?.kickoffSince ?? 0)
  )
    return false;
  const time = parseKickoffChat(msg.content ?? "", Date.parse(msg.timestamp));
  return (
    time?.choices &&
    Object.values(time.choices).includes(p.at) &&
    senderConfirmation(p.id, p, { user: msg.author!.id, side: p.proposer })
      .author === p.votes[p.proposer]
  );
}

async function readTarget(
  g: Game,
  p: Proposal,
  id: string,
  read: typeof readDiscord,
) {
  const path = "/channels/" + g.threadId + "/messages/" + id;
  let msg: Target;
  try {
    msg = await read(path);
  } catch (e) {
    if (e instanceof Error && e.message === "Discord read failed 404")
      return [];
    throw e;
  }
  if (msg.id !== id || msg.channel_id !== g.threadId) return [];
  const card = id === p.messageId;
  if (card ? !matchesTarget(msg, g, p) : !validSource(msg, g, p)) return [];
  const votes: Approval[] = [];
  for (const r of msg.reactions ?? []) {
    const emoji = approvalEmoji(r.emoji);
    if (!emoji || !r.count) continue;
    const types = r.count_details
      ? [
          ...(r.count_details.normal ? [0] : []),
          ...(r.count_details.burst ? [1] : []),
        ]
      : [0];
    for (const type of types) {
      const users: { id: string; bot?: boolean }[] = await read(
        path +
          "/reactions/" +
          encodeURIComponent(emoji) +
          "?type=" +
          type +
          "&limit=100",
      );
      if (users.length >= 100) throw Error("Incomplete reaction list");
      for (const u of users) {
        if (u.bot || !snowflake(u.id)) continue;
        const key = createHash("sha256")
          .update([p.id, id, emoji, type, u.id].join("/"))
          .digest("hex");
        votes.push({ user: u.id, key });
      }
    }
  }
  return votes;
}

// Reaction timestamps aren't part of Discord's user list. On reused cards
// and newly resolved time zones, remember which approvals predate the edit.
export async function reactions(g: Game, baseline = false, read = readDiscord) {
  const p = g.kickoffProposal;
  if (
    !p ||
    p.status !== "pending" ||
    p.choices ||
    !p.proposer ||
    !p.votes[p.proposer] ||
    !snowflake(g.threadId) ||
    !snowflake(p.messageId) ||
    !snowflake(p.id)
  )
    return;
  const source = p.sourceId === undefined ? p.id : p.sourceId;
  const card = await readTarget(g, p, p.messageId, read);
  const original =
    snowflake(source) && source !== p.messageId
      ? await readTarget(g, p, source, read)
      : [];
  const blocked = new Set(p.priorReactions);
  const users = new Set<string>(),
    prior: string[] = [];
  const capture = baseline || p.priorReactions === undefined;
  function collect(list: Approval[], preexisting: boolean) {
    for (const v of list) {
      if (blocked.has(v.key) || (capture && preexisting)) prior.push(v.key);
      else users.add(v.user);
    }
  }
  collect(card, baseline || BigInt(p.messageId) < BigInt(p.id));
  collect(original, source !== p.id);
  return { prior: prior.sort(), users: [...users] };
}
