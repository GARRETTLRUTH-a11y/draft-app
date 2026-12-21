export const GENESIS_STARTING_BANKROLL = 500;

export type Team = {
  name: string;
  record: string;
  rank: number | null;
  overall: number;
  offense: number;
  defense: number;
  wins: number;
  losses: number;
};
export type Side = "away" | "home";
export type Market = "spread" | "moneyline" | "total";
export const markets: Market[] = ["spread", "moneyline", "total"];
export const labels = {
  spread: "Spread",
  moneyline: "Moneyline",
  total: "Total",
};
export type Score = { away: number; home: number };
export type Event = {
  id: string;
  week: number;
  away: Team;
  home: Team;
  neutral: boolean;
  kickoff: number | null;
  status: "scheduled" | "locked" | "void" | "final" | "review";
  score: Score | null;
  line: ReturnType<typeof prices> | null;
};
export type Book = {
  picksPause?: number;
  draftPause?: number;
  season: number;
  week: number | null;
  checkedAt: number;
  syncedAt: string | null;
  fresh: boolean;
  version: number;
  schools: string[];
  events: Event[];
};
export type Drafts = {
  checkedAt: number;
  week: number | null;
  season: number;
  version: number;
  messages: string[];
};
export type Feed = Book & { automatic: Drafts | null };

const half = (n: number) => Math.round(n * 2) / 2;
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
// Regress short records toward .500 so a Week 0 win cannot dominate the line.
export function prices(a: Team, h: Team, neutral = false, genesis?: number) {
  // With no coach context, price only from team attributes and venue.
  // A general W-L record mixes PvP and CPU games.
  const ratings =
    clamp((h.overall - a.overall) * 0.25, -3, 3) +
    clamp((h.offense - a.offense + h.defense - a.defense) * 0.07, -1.5, 1.5);
  const venue = neutral ? 0 : 1;
  const raw = ratings + venue;
  const spread = genesis ?? (Math.sign(raw) * half(Math.abs(raw)) || 0);
  const total = half(
    clamp(
      54.5 + 0.55 * (a.offense + h.offense - a.defense - h.defense),
      31.5,
      88.5,
    ),
  );
  const favorite = Math.round(100 * Math.exp(Math.abs(spread) / 11));
  const homeML = spread >= 0 ? -favorite : favorite,
    awayML = -homeML;
  return {
    spread,
    total,
    awayML,
    homeML,
    ratings: half(ratings),
    record: 0,
    venue,
  };
}
export type Offer = {
  market: Market;
  side: Side;
  points: number;
  odds: number;
};
export function offer(
  line: ReturnType<typeof prices>,
  market: Market,
  side: Side,
): Offer {
  const points =
    market === "spread"
      ? side === "away"
        ? line.spread
        : -line.spread
      : market === "total"
        ? line.total
        : 0;
  return {
    market,
    side,
    points,
    odds:
      market === "moneyline"
        ? side === "away"
          ? line.awayML
          : line.homeML
        : 100,
  };
}
export const signed = (n: number) => (n > 0 ? "+" + n : String(n));
export function priceLabel(o: Offer) {
  return o.market === "moneyline"
    ? signed(o.odds)
    : o.market === "spread"
      ? o.points === 0
        ? "PK"
        : signed(o.points)
      : (o.side === "away" ? "Over " : "Under ") + o.points;
}
export const profit = (wager: number, odds: number) =>
  Math.round(wager * (odds < 0 ? 100 / -odds : odds / 100) * 100) / 100;
export type Ticket = Offer & {
  eventId: string;
  week: number;
  away: string;
  home: string;
  school: string;
  stake: number;
  placed: number;
  lock: number;
};
export type Ledger = { timers: Record<string, number>; tickets: Ticket[] };
export function emptyLedger(): Ledger {
  return { timers: {}, tickets: [] };
}
export function cutoff(e: Event, l: Ledger) {
  const local = l.timers[e.id];
  return local && Number.isFinite(local)
    ? Math.min(local, e.kickoff ?? Infinity)
    : e.kickoff;
}
export function status(b: Book, e: Event, l: Ledger, now: number) {
  if (e.status !== "scheduled") return e.status;
  if (
    (b.picksPause ?? 0) > now ||
    !b.fresh ||
    !b.syncedAt ||
    now - Date.parse(b.syncedAt) > 86400000 ||
    !e.line ||
    e.week !== b.week
  )
    return "paused";
  const lock = cutoff(e, l);
  return lock === null ? "needs time" : lock <= now ? "locked" : "open";
}
export function validFinal(s: Score) {
  return (
    [s.away, s.home].every((n) => Number.isSafeInteger(n) && n >= 0) &&
    s.away !== s.home
  );
}
export function grade(o: Offer, s: Score) {
  if (!validFinal(s)) return "pending";
  const margin =
    o.market === "total"
      ? (s.away + s.home - o.points) * (o.side === "away" ? 1 : -1)
      : (s.away - s.home) * (o.side === "away" ? 1 : -1) +
        (o.market === "spread" ? o.points : 0);
  return margin === 0 ? "push" : margin > 0 ? "won" : "lost";
}
export function outcome(t: Ticket, b: Book) {
  const game = b.events.find(
    (g) =>
      g.id === t.eventId &&
      g.away.name === t.away &&
      g.home.name === t.home &&
      g.week === t.week,
  );
  if (!game) return "pending";
  if (
    game.status === "void" ||
    (game.kickoff !== null && game.kickoff <= t.placed)
  )
    return "void";
  return game.score && game.status === "final"
    ? grade(t, game.score)
    : "pending";
}
export function account(b: Book, l: Ledger, school: string) {
  const tickets = l.tickets.filter((t) => t.school === school);
  let net = 0,
    held = 0,
    wins = 0,
    losses = 0,
    pushes = 0;
  for (const t of tickets) {
    const result = outcome(t, b);
    if (result === "pending") held += t.stake;
    if (result === "won") {
      wins++;
      net += profit(t.stake, t.odds);
    }
    if (result === "lost") {
      losses++;
      net -= t.stake;
    }
    if (result === "push") pushes++;
  }
  net = Math.round(net * 100) / 100;
  const balance = Math.round((GENESIS_STARTING_BANKROLL + net) * 100) / 100;
  return {
    school,
    wins,
    losses,
    pushes,
    net,
    held,
    balance,
    available: Math.round((balance - held) * 100) / 100,
  };
}
export function addTimer(
  b: Book,
  l: Ledger,
  eventId: string,
  time: number,
  now: number,
): Ledger {
  const e = b.events.find((g) => g.id === eventId);
  if (
    !e ||
    status(b, e, l, now) !== "needs time" ||
    !Number.isSafeInteger(time) ||
    time <= now
  )
    throw Error("Choose a future preview kickoff for an untimed game.");
  return { ...l, timers: { ...l.timers, [eventId]: time } };
}
export function place(
  b: Book,
  l: Ledger,
  eventId: string,
  school: string,
  pick: Offer,
  stake: number,
  now: number,
): Ledger {
  const e = b.events.find((g) => g.id === eventId);
  if (
    !e?.line ||
    status(b, e, l, now) !== "open" ||
    !b.schools.includes(school) ||
    now - b.checkedAt > 60000
  )
    throw Error("Market unavailable. Refresh the board.");
  const current = offer(e.line, pick.market, pick.side);
  if (current.odds !== pick.odds || current.points !== pick.points)
    throw Error("The price changed. Select the current line again.");
  if (
    l.tickets.some(
      (t) =>
        t.eventId === eventId &&
        t.school === school &&
        t.market === pick.market,
    )
  )
    throw Error("This school already has a ticket in this market.");
  if (
    !Number.isSafeInteger(stake) ||
    stake < 1 ||
    stake > account(b, l, school).available
  )
    throw Error("Use whole credits within your available balance.");
  const ticket = {
    ...current,
    eventId,
    school,
    away: e.away.name,
    home: e.home.name,
    week: e.week,
    placed: now,
    lock: cutoff(e, l)!,
    stake,
  };
  return { ...l, tickets: [ticket, ...l.tickets] };
}
const safe = (s: string) => s.replace(/[@<>*_~|`\r\n]/g, "").slice(0, 48);
export function announcements(b: Book): Drafts {
  const messages: string[] = [];
  if (b.fresh && b.week !== null)
    for (const g of b.events) {
      if (g.week !== b.week && !(g.week === b.week - 1 && g.status === "final"))
        continue;
      const a = safe(g.away.name),
        h = safe(g.home.name);
      const title =
        "**Genesis Sportsbook · " +
        b.season +
        " Week " +
        g.week +
        " · Preview**\n";
      if (g.status === "final" && g.score)
        messages.push(
          title +
            "Final · " +
            a +
            " " +
            g.score.away +
            " – " +
            h +
            " " +
            g.score.home +
            "\nTotal points · " +
            (g.score.away + g.score.home),
        );
      else if (
        g.status === "scheduled" &&
        g.line &&
        (!g.kickoff || g.kickoff > b.checkedAt)
      ) {
        const line = g.line;
        messages.push(
          title +
            a +
            " at " +
            h +
            "\nSpread · " +
            (line.spread === 0
              ? "Pick ’em"
              : (line.spread < 0 ? a : h) + " −" + Math.abs(line.spread)) +
            "\nMoneyline · " +
            a +
            " " +
            signed(line.awayML) +
            " / " +
            h +
            " " +
            signed(line.homeML) +
            "\nOver / under · " +
            line.total +
            "\n" +
            (g.kickoff
              ? "Locks <t:" + Math.floor(g.kickoff / 1000) + ":F>"
              : "Awaiting scheduled kickoff") +
            " · Play credits only",
        );
      }
    }
  return {
    messages,
    week: b.week,
    season: b.season,
    version: b.version,
    checkedAt: b.checkedAt,
  };
}
