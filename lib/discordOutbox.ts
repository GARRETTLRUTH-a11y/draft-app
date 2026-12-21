import { createHash } from "node:crypto";
import { gameLine, teamKey } from "./dynasty";
import { tickets } from "./pickLedger";
import { sameMatch, type Patch } from "./roomPreview";
import type { GenesisPickMatchup, SeasonData } from "./season";
import type { WeeklyView } from "./weeklyPreview";
import type { Poll } from "./recruiting";
import { type Dispatch, safeText, weekButtons } from "./discordCards";

export function queue(p: Patch, entry: Dispatch) {
  p.messages = [
    {
      ...entry,
      name: safeText(entry.name),
      text: safeText(entry.text).slice(0, 5000),
    },
    ...p.messages,
  ].slice(0, 80);
}
export function thread(m: GenesisPickMatchup) {
  return {
    channel: "matchups" as const,
    thread: safeText(m.threadName),
    teams: [m.awayTeam, m.homeTeam],
  };
}
export function resultCard(
  m: GenesisPickMatchup,
  time: string,
  corrected = false,
): Dispatch {
  const slips = tickets(m);
  const away = m.finalAwayScore!,
    home = m.finalHomeScore!;
  const winner = away > home ? m.awayTeam : m.homeTeam;
  const totals = [
    ...new Set(
      slips
        .filter((t) => t.price.market === "total")
        .map((t) => t.price.points),
    ),
  ];
  const grades = [
    "Spread · " +
      (m.atsWinner === "away"
        ? m.awayTeam
        : m.atsWinner === "home"
          ? m.homeTeam
          : "Push"),
    "Moneyline · " + winner,
    ...totals.map(
      (n) =>
        "Total · " +
        (away + home === n ? "Push " : away + home > n ? "Over " : "Under ") +
        n,
    ),
  ];
  return {
    ...thread(m),
    name: corrected ? "Score correction" : "Result",
    time,
    text:
      m.status === "voided"
        ? m.threadName + " · Voided · stakes returned"
        : [
            m.awayTeam +
              " " +
              away +
              " – " +
              home +
              " " +
              m.homeTeam +
              " · Final",
            ...grades,
            slips.length + " tickets graded",
          ].join("\n"),
  };
}
// Keep event keys independent of the rolling display history. Automated updates
// return the same object on a no-op so callers can skip conditional writes.
function batch(p: Patch, now: number) {
  let next = p;
  function emit(id: string, entry: Omit<Dispatch, "time">) {
    const key = createHash("sha256").update(id).digest("hex").slice(0, 32);
    if (next.events?.includes(key)) return;
    if (next === p) next = { ...p, version: p.version + 1 };
    next.events = [key, ...(next.events ?? [])].slice(0, 1800);
    queue(next, { ...entry, time: new Date(now).toISOString() });
  }
  return { emit, read: () => next };
}
export function recruitingCards(p: Patch, old: Poll | null, poll: Poll) {
  if (
    !old ||
    old.season !== poll.season ||
    poll.season !== p.season ||
    poll === old
  )
    return p;
  const b = batch(p, Date.parse(poll.checkedAt));
  const prior = new Set(old.seen);
  for (const a of poll.alerts.slice().reverse())
    if (!prior.has(a.id))
      b.emit("recruit/" + a.id, {
        channel: "recruiting",
        name: a.kind + " · " + a.period,
        text: [a.headline, a.body].join("\n"),
        teams: a.schools,
      });
  return b.read();
}
export function weeklyCards(
  p: Patch,
  room: SeasonData,
  view: WeeklyView,
  now: number,
  matchups = true,
) {
  const b = batch(p, now);
  const stage = view.review.week.stage;
  const { drafts, games, readyToReview, verified } = view.details;
  const key = p.season + "/" + stage;
  const controls = weekButtons(p.season, stage);
  const prior = p.botStage;
  if (prior !== undefined && stage < prior) return p;
  if (prior !== undefined && stage > prior)
    b.emit("week/" + key, {
      channel: "weekly",
      name: "Week opening",
      text: drafts.announcement,
      controls,
    });
  if (readyToReview)
    b.emit("review/" + key, {
      channel: "weekly",
      name: "Ready for review",
      text: drafts.reminder,
    });
  const listed = room.genesisPicks?.matchups ?? [];
  if (verified)
    for (const g of games) {
      if (
        !g.final ||
        listed.some((m) => sameMatch(m, p.season, stage, g.away, g.home))
      )
        continue;
      const k = [key, teamKey(g.away), teamKey(g.home), g.final].join("/");
      b.emit(k, {
        name: "Final · " + g.kind,
        channel: "results",
        text: view.review.week.label + " · " + gameLine(g),
        teams: [g.away, g.home],
      });
    }
  if (matchups)
    for (const m of listed) {
      if (
        !m.scheduledKickoffAt ||
        m.status !== "open" ||
        !sameMatch(m, p.season, stage, m.awayTeam, m.homeTeam)
      )
        continue;
      if (p.games.some((g) => g.id === m.id && g.status !== "open")) continue;
      const left = Date.parse(m.scheduledKickoffAt) - now;
      if (!Number.isFinite(left) || left > 1800000 || left < -3600000) continue;
      const locked = left <= 0;
      b.emit([m.id, m.scheduledKickoffAt, locked].join("/"), {
        ...thread(m),
        name: locked ? "Picks closed" : "Kickoff reminder",
        text:
          m.threadName +
          " · " +
          (locked
            ? "Picks closed at kickoff."
            : "Kickoff <t:" +
              Math.floor(Date.parse(m.scheduledKickoffAt) / 1000) +
              ":R>. Away coach streams."),
      });
    }
  const next = b.read();
  return prior === stage
    ? next
    : { ...next, botStage: stage, version: p.version + 1 };
}
