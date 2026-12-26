import { createHash } from "node:crypto";
import type { GenesisPickMatchup as Game, SeasonData } from "./season";
import { wagerClosed } from "./weeklyWager";
import { zones, type KickoffTime } from "./kickoffTime";

export type Side = "away" | "home";
export type Proposal = KickoffTime & {
  id: string;
  last: string;
  sourceId?: string | null;
  priorReactions?: string[];
  author?: string;
  proposer?: Side | null; // null when an older proposal has no verifiable sender
  messageId?: string;
  openedAt?: number;
  respondedAt?: Partial<Record<Side, number>>;
  votes: Partial<Record<Side, string>>;
  status: "pending" | "confirmed" | "declined" | "expired";
  dirty: boolean;
  commissionerConfirmed?: boolean;
};
export function schedulable(room: SeasonData, g: Game, now: number) {
  return (
    !wagerClosed(room, g, now) &&
    !g.cpuOnly &&
    !g.watch?.review &&
    !g.watch?.candidate &&
    !g.watch?.delayed &&
    (!g.scheduledKickoffAt || Date.parse(g.scheduledKickoffAt) > now)
  );
}
export function senderConfirmation(
  id: string,
  time: KickoffTime,
  source?: { user: string; side: Side },
) {
  const author = source && actor(id, source.user);
  return {
    author,
    proposer: source?.side ?? null,
    // Only the other coach's confirmation is a response for timing statistics.
    votes: source && author && !time.choices ? { [source.side]: author } : {},
  };
}
export function suggest(
  g: Game,
  time: KickoffTime,
  id: string,
  now: number,
  explicit = false,
  source?: { user: string; side: Side },
): Game {
  const p = g.kickoffProposal;
  const at = Date.parse(time.at);
  if (
    (time.choices && !source) ||
    !Number.isFinite(at) ||
    at <= now ||
    (!explicit && g.scheduledKickoffAt) ||
    (!time.choices && time.at === g.scheduledKickoffAt) ||
    (p &&
      (BigInt(id) <= BigInt(p.last) ||
        (p.at === time.at &&
          !!p.choices === !!time.choices &&
          (p.status === "pending" || (!explicit && p.status === "declined")))))
  )
    return g;
  return {
    ...g,
    kickoffProposal: {
      ...time,
      ...senderConfirmation(id, time, source),
      id,
      sourceId: explicit ? null : id,
      openedAt: now,
      last: id,
      messageId: p?.messageId ?? g.kickoffScheduleMessageId,
      status: "pending",
      dirty: true,
    },
  };
}
function actor(id: string, user: string) {
  return createHash("sha256")
    .update(id + "/" + user)
    .digest("hex");
}
export function chooseZone(
  g: Game,
  code: string,
  user: string,
  side: Side,
  event: string,
  now: number,
) {
  const p = g.kickoffProposal;
  if (
    !p?.choices ||
    p.status !== "pending" ||
    p.author !== actor(p.id, user) ||
    p.proposer !== side ||
    !Object.hasOwn(p.choices, code) ||
    !Object.hasOwn(zones, code)
  )
    return g;
  const chosen = suggest(
    g,
    { at: p.choices[code], zone: zones[code] },
    event,
    now,
    true,
    { user, side },
  );
  if (chosen !== g && chosen.kickoffProposal)
    chosen.kickoffProposal.sourceId = p.sourceId;
  return chosen;
}
export function vote(
  g: Game,
  action: "confirm" | "decline",
  user: string,
  side: Side,
  revision: string,
  eventId: string,
  now: number,
): Game {
  const p = g.kickoffProposal;
  if (
    !p ||
    p.status !== "pending" ||
    (p.choices && action === "confirm") ||
    p.id !== revision ||
    Date.parse(p.at) <= now ||
    BigInt(eventId) <= BigInt(p.id)
  )
    return g;
  const hash = actor(p.id, user);
  const last = BigInt(p.last) > BigInt(eventId) ? p.last : eventId;
  if (action === "decline")
    return {
      ...g,
      kickoffProposal: {
        ...p,
        status: "declined",
        votes: {},
        last,
        dirty: true,
      },
    };
  return confirmSide(g, p, hash, side, last, now);
}
export function reactionVote(
  g: Game,
  user: string,
  side: Side,
  revision: string,
  now: number,
) {
  const p = g.kickoffProposal;
  if (
    !p ||
    p.id !== revision ||
    p.status !== "pending" ||
    p.choices ||
    !p.proposer ||
    p.proposer === side ||
    !p.votes[p.proposer] ||
    !(Date.parse(p.at) > now)
  )
    return g;
  return confirmSide(g, p, actor(p.id, user), side, p.last, now);
}
function confirmSide(
  g: Game,
  p: Proposal,
  hash: string,
  side: Side,
  last: string,
  now: number,
): Game {
  if (p.votes[side] || Object.values(p.votes).includes(hash)) return g;
  const votes = { ...p.votes, [side]: hash };
  const confirmed = !!(votes.away && votes.home);
  const next: Proposal = {
    ...p,
    last,
    votes,
    respondedAt: { ...p.respondedAt, [side]: now },
    dirty: true,
    status: confirmed ? "confirmed" : "pending",
  };
  if (!confirmed) return { ...g, kickoffProposal: next };
  return {
    ...g,
    kickoffProposal: next,
    scheduledKickoffAt: p.at,
    scheduledKickoffTimeZone: p.zone,
    kickoffScheduleMessageId: p.messageId,
    autoLockAtKickoff: g.autoLockAtKickoff !== false,
    kickoffReminderSentAt: undefined,
  };
}
// Commissioner attestation is distinct from a coach vote and response time.
export function confirmAgreement(g: Game, event: string, now: number): Game {
  const p = g.kickoffProposal;
  if (
    !p ||
    p.status !== "pending" ||
    p.choices ||
    !(Date.parse(p.at) > now) ||
    BigInt(event) < BigInt(p.last)
  )
    return g;
  return {
    ...g,
    kickoffProposal: {
      ...p,
      commissionerConfirmed: true,
      status: "confirmed",
      dirty: true,
      last: event,
    },
    scheduledKickoffAt: p.at,
    scheduledKickoffTimeZone: p.zone,
    kickoffScheduleMessageId: p.messageId,
    autoLockAtKickoff: g.autoLockAtKickoff !== false,
    kickoffReminderSentAt: undefined,
  };
}
export function expire(g: Game, open: boolean, now: number): Game {
  const p = g.kickoffProposal;
  if (!p || p.status !== "pending" || (open && Date.parse(p.at) > now))
    return g;
  return {
    ...g,
    kickoffProposal: {
      ...p,
      status: "expired",
      votes: {},
      dirty: !!p.messageId,
    },
  };
}
function stamp(iso: string) {
  const s = Math.floor(Date.parse(iso) / 1000);
  return "<t:" + s + ":F> · <t:" + s + ":R>";
}
export function kickoffCard(g: Game) {
  const p = g.kickoffProposal!;
  const title =
    p.status === "confirmed"
      ? "Kickoff confirmed"
      : p.status === "pending"
        ? "Proposed kickoff"
        : p.status === "declined"
          ? "Time declined"
          : "Proposal expired";
  const clean = (s: string) =>
    s
      .replace(/[\r\n\x60@<>*_~|]/g, " ")
      .trim()
      .slice(0, 80);
  const teams =
    clean(g.awayTeam) + (g.neutral ? " vs " : " at ") + clean(g.homeTeam);
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: p.zone || "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(Date.parse(p.at));
  const pending = p.status === "pending";
  const confirmed = p.status === "confirmed";
  const previous =
    g.scheduledKickoffAt && !confirmed && g.status === "open"
      ? "Current kickoff still stands · " + stamp(g.scheduledKickoffAt)
      : "";
  const button = (action: string, style: number, label: string) => ({
    type: 2,
    style,
    label,
    custom_id: "gko:" + action + ":" + p.id,
  });
  if (pending && p.choices) {
    const choices = p.choices;
    const buttons = Object.keys(zones)
      .filter((code) => Object.hasOwn(choices, code))
      .map((code) => {
        const iso = choices[code];
        const day = new Intl.DateTimeFormat("en-US", {
          weekday: "short",
          timeZone: zones[code],
        }).format(Date.parse(iso));
        return button("zone" + code, 1, day + " · " + code);
      });
    return {
      content: [
        "🏈 **Which time zone? · " + teams + "**",
        clean(p.proposer === "away" ? g.awayTeam : g.homeTeam) +
          ", choose the zone you meant for **" +
          p.wallLabel +
          "**.",
        "Choosing a time zone confirms your side. Your opponent confirms next.",
        previous,
      ]
        .filter(Boolean)
        .join("\n"),
      allowed_mentions: { parse: [] },
      components: [
        { type: 1, components: buttons },
        {
          type: 1,
          components: [
            button("change", 2, "Suggest another time"),
            button("decline", 2, "Dismiss"),
          ],
        },
      ],
    };
  }
  const content = [
    (confirmed ? "✅" : "🏈") + " **" + title + " · " + teams + "**",
    pending || confirmed ? stamp(p.at) : "",
    pending || confirmed
      ? "**" + label + "** · Discord shows your local time above."
      : "",
    pending || confirmed
      ? confirmed && p.commissionerConfirmed
        ? "Agreed kickoff confirmed by the commissioner."
        : (["away", "home"] as const)
            .map(
              (side) =>
                (p.votes[side] ? "✅ " : "◯ ") +
                clean(g[side === "away" ? "awayTeam" : "homeTeam"]) +
                (p.votes[side] ? " confirmed" : " waiting"),
            )
            .join("   ·   ")
      : "",
    previous,
    pending
      ? p.votes.away || p.votes.home
        ? clean(p.votes.away ? g.homeTeam : g.awayTeam) +
          ", tap **Confirm kickoff**, react 👍 to this card" +
          (p.sourceId ? " or the original time proposal" : "") +
          ", or reply **sounds good** or **that works**."
        : "Both coaches must confirm this time."
      : confirmed
        ? g.autoLockAtKickoff === false
          ? "Kickoff auto-lock is off."
          : "Picks close at kickoff or when the stream starts."
        : g.status === "open"
          ? "Use /schedule to propose a new time."
          : "",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    content,
    allowed_mentions: { parse: [] },
    components: pending
      ? [
          {
            type: 1,
            components: [
              button("confirm", 3, "Confirm kickoff"),
              button("change", 1, "Suggest another time"),
              button("decline", 2, "Can’t make it"),
              button("agreed", 2, "Commish · Confirm Agreement"),
            ],
          },
        ]
      : [],
  };
}
