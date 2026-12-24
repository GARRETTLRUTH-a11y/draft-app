import { senderConfirmation, type Proposal } from "./kickoff";
import { parseKickoffChat } from "./kickoffTime";
import { eligibleMessage, snowflake, type Message } from "./pvpStream";
import type { GenesisPickMatchup as Game } from "./season";

type Chat = Message & {
  message_reference?: {
    message_id?: string;
    channel_id?: string;
    type?: number;
  };
  referenced_message?: Chat | null;
  components?: { components?: { custom_id?: string }[] }[];
};

// Deliberately whole-message matching. Questions, conditions, alternative
// times and emoji-only text are not a vote.
export function kickoffAgreement(text: string) {
  if (!text || text.length > 100 || /[\n\r]/.test(text)) return false;
  return /^(?:(?:yes|yep|yeah|ok|okay)[,!. ]+)?(?:sounds good(?: to me)?|that (?:works|sounds good)(?: for me)?|works for me|that works for me too|i confirm|kickoff confirmed|lets do it|let’s do it|let's do it)[!. ]*(?:👍[🏻-🏿]?|✅|🤝)?[!. ]*$/iu.test(
    text.trim().replace(/[ \t]+/g, " "),
  );
}

export function replyCandidate(g: Game, messages: Message[], now: number) {
  const p = g.kickoffProposal;
  if (
    !p ||
    p.status !== "pending" ||
    !p.proposer ||
    !p.votes[p.proposer] ||
    p.choices ||
    !snowflake(p.id) ||
    !snowflake(p.last) ||
    g.watch?.stream ||
    Date.parse(p.at) <= now
  )
    return;
  const since = Math.max(now - 300000, g.watch?.kickoffSince ?? 0);
  return messages
    .filter(
      (m) =>
        snowflake(m.id) &&
        BigInt(m.id) > BigInt(p.last) &&
        !m.edited_timestamp &&
        eligibleMessage(m, g, since),
    )
    .sort((a, b) => (BigInt(a.id) > BigInt(b.id) ? -1 : 1))[0];
}

export function matchesTarget(target: Chat, g: Game, p: Proposal) {
  if (target.channel_id !== g.threadId) return false;
  if (target.id === p.messageId) {
    return (
      !!target.author?.bot &&
      !target.webhook_id &&
      target.components?.some((row) =>
        row.components?.some((b) => b.custom_id === "gko:confirm:" + p.id),
      )
    );
  }
  if (
    target.id !== p.id ||
    target.edited_timestamp ||
    !eligibleMessage(target, g, g.watch?.kickoffSince ?? 0)
  )
    return false;
  const time = parseKickoffChat(
    target.content ?? "",
    Date.parse(target.timestamp),
  );
  return (
    time &&
    !time.choices &&
    time.at === p.at &&
    time.zone === p.zone &&
    p.proposer &&
    senderConfirmation(p.id, time, {
      user: target.author!.id,
      side: p.proposer,
    }).author === p.votes[p.proposer]
  );
}

// Read Discord again only for a likely affirmative reply. The scan can
// overlap multiple polls and omits bot cards and edited messages.
export function addressesKickoff(g: Game, candidate: Message, recent: Chat[]) {
  const p = g.kickoffProposal;
  if (!p || p.status !== "pending" || p.choices || !p.proposer) return false;
  const index = recent.findIndex((m) => m.id === candidate.id);
  if (index < 0 || recent.slice(0, index).some((m) => !m.author?.bot))
    return false;
  const reply = recent[index];
  if (
    reply.edited_timestamp ||
    !reply.author ||
    reply.author.id !== candidate.author?.id ||
    !eligibleMessage(reply, g, g.watch?.kickoffSince ?? 0) ||
    !kickoffAgreement(reply.content ?? "")
  )
    return false;
  const at = Date.parse(reply.timestamp);
  const ref = reply.message_reference;
  if (reply.type === 19 || ref) {
    if (
      !ref?.message_id ||
      ref.type ||
      (ref.channel_id && ref.channel_id !== g.threadId)
    )
      return false;
    const target =
      recent.find((m) => m.id === ref.message_id) ?? reply.referenced_message;
    return (
      !!target &&
      target.id === ref.message_id &&
      !!matchesTarget(target, g, p) &&
      Date.parse(target.edited_timestamp || target.timestamp) <= at
    );
  }
  // A plain answer must follow the current proposal or card, with no
  // intervening conversation. A counteroffer can edit an older card.
  for (const target of recent.slice(index + 1)) {
    const stamp = Date.parse(target.edited_timestamp || target.timestamp);
    if (matchesTarget(target, g, p))
      return stamp <= at && at - stamp <= 30 * 60000;
    if (
      !p.messageId ||
      !p.openedAt ||
      BigInt(target.id) > BigInt(p.id) ||
      Date.parse(target.timestamp) >= p.openedAt
    )
      return false;
  }
  return false;
}
