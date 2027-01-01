import {
  type GenesisPickMatchup as Game,
  type SeasonData as Room,
  periodHeading,
  isPlayerAccountedFor,
} from "./season";
import { teamKey } from "./dynasty";
import { cpuMatch, cpuAt } from "./autopilot";
import { thisWeek } from "./playerWeek";
import { clock, type Options, type Review } from "./botDesk";
import type { Article } from "./handbook";
import { normalize } from "./rulebook";
export const weekName = (r: Room) =>
  periodHeading(r.periodLabel, r.currentWeek, r.seasonYear);
const clean = (v: string) => v.toLowerCase().trim();
const eq = (a: string, b: string) => teamKey(a) === teamKey(b);
export const current = (r: Room) =>
  (r.genesisPicks?.matchups || []).filter(
    (g) => thisWeek(r, g) && !cpuMatch(r, g) && g.status !== "voided"
  );
export const openGames = (r: Room) =>
  current(r).filter((g) => g.status !== "settled");
const finals = (r: Room) =>
  (r.genesisPicks?.matchups || []).filter(
    (g) =>
      g.status === "settled" &&
      !g.ruling &&
      !g.cpuOnly &&
      !g.voidReason &&
      Number.isInteger(g.finalAwayScore) &&
      Number.isInteger(g.finalHomeScore) &&
      g.finalAwayScore !== g.finalHomeScore
  );
export function coachStats(r: Room, name: string, other?: string) {
  const played = (r.genesisHistory?.games || []).filter(
    (g) =>
      g.gameType === "pvp" &&
      g.playerA &&
      g.playerB &&
      ((clean(g.playerA) === clean(name) &&
        (!other || clean(g.playerB) === clean(other))) ||
        (clean(g.playerB) === clean(name) &&
          (!other || clean(g.playerA) === clean(other))))
  );
  const unique = [...new Map(played.map((x) => [x.id, x])).values()];
  const diffs = unique.map(
    (g) => (g.scoreA - g.scoreB) * (clean(g.playerA!) === clean(name) ? 1 : -1)
  );
  const record = diffs.length
    ? diffs.filter((n) => n > 0).length +
      "–" +
      diffs.filter((n) => n < 0).length +
      (diffs.includes(0) ? "–" + diffs.filter((n) => !n).length : "")
    : "No recorded meetings";
  const honors =
    r.genesisHistory?.postseasonAchievements?.filter(
      (a) => a.player && clean(a.player) === clean(name)
    ) || [];
  const titles = honors.filter((a) => a.type === "championship").length;
  const conf = honors.filter(
    (a) => a.type === "conference_championship"
  ).length;
  return {
    record,
    titles,
    conf,
    recent: unique
      .sort(
        (a, b) =>
          (b.seasonYear || 0) - (a.seasonYear || 0) ||
          (b.sourceTimestamp || "").localeCompare(a.sourceTimestamp || "")
      )
      .slice(0, 4)
      .map((g) =>
        [g.seasonYear, g.stage, g.teamA, g.scoreA + "–" + g.scoreB, g.teamB]
          .filter(Boolean)
          .join(" ")
      ),
  };
}
export function nextGame(r: Room, team: string) {
  const g = current(r).find(
    (x) => eq(team, x.awayTeam) || eq(team, x.homeTeam)
  );
  if (!g) {
    const w = r.dynastyWeek;
    const cpu =
      w?.stage === r.currentWeek && w.year === r.seasonYear
        ? w.games.find((x) => eq(team, x.away) || eq(team, x.home))
        : null;
    return cpu
      ? cpu.away + " at " + cpu.home + " · " + (cpu.final || "No final yet")
      : "No confirmed matchup for " + team + " this week.";
  }
  const rating = (t: string) =>
    r.players.find((p) => p.team && eq(p.team, t))?.overallRating;
  const side = (t: string) => t + (rating(t) ? " (" + rating(t) + " OVR)" : "");
  return [
    side(g.awayTeam) + " at " + side(g.homeTeam),
    g.status === "settled"
      ? "Final " + g.finalAwayScore + "–" + g.finalHomeScore
      : g.scheduledKickoffAt && Date.parse(g.scheduledKickoffAt)
      ? "Kickoff <t:" +
        Math.floor(Date.parse(g.scheduledKickoffAt) / 1000) +
        ":F>"
      : g.kickoffProposal?.status === "pending"
      ? "Kickoff awaiting confirmation"
      : "Kickoff TBD",
    g.displayLine,
    g.threadId ? "<#" + g.threadId + ">" : "",
  ]
    .filter(Boolean)
    .join("\n");
}
export function rulesAnswer(articles: Article[], q: string) {
  const words = normalize(q).split(" ").filter(Boolean);
  if (!words.length)
    return "Search by a word or phrase, such as streaming or fourth down.";
  const hits = articles.filter((a) => {
    const text = normalize([a.label, a.section, a.title, a.body].join(" "));
    return words.every((w) => text.includes(w));
  });
  return (
    (hits
      .slice(0, 3)
      .map((a) => {
        const index = a.body.toLowerCase().indexOf(words[0]),
          start = Math.max(0, index - 105);
        return (
          "**" +
          a.label +
          " · " +
          a.title +
          "**\n" +
          (start ? "…" : "") +
          a.body.slice(start, start + 400) +
          (a.body.length > start + 400 ? "…" : "")
        );
      })
      .join("\n\n") || "No matching articles. Try fewer words.") +
    "\nhttps://genesiscfb.vercel.app/rules"
  );
}
export type Contact = { time: number; side: number; attempt: boolean };
const stamp = (t: number) =>
  new Date(t).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });
// Older windows only store an Eastern wall-clock hour. A repeated fall
// hour ends at the later instant. A missing spring hour needs manual review.
function advanceWindowEnd(w: Room["advanceWindow"]) {
  if (!w || w.customText?.trim()) return null;
  if (w.exactAt)
    return Number.isFinite(Date.parse(w.exactAt)) ? new Date(w.exactAt) : null;
  const base = Date.parse(w.date + "T00:00:00Z");
  if (!Number.isFinite(base) || !Number.isInteger(w.endHour)) return null;
  for (const offset of [5, 4]) {
    const ts = base + (w.endHour + offset) * 3600000;
    const local = clock(ts);
    if (local.date === w.date && local.minutes === w.endHour * 60)
      return new Date(ts);
  }
  return null;
}
export function review(
  r: Room,
  g: Game,
  events: Contact[],
  complete: boolean,
  grace: number,
  now: number
): Review {
  const sides = [g.awayTeam, g.homeTeam];
  const proposal = g.kickoffProposal;
  const data = events.filter(
    (x) => x.time >= Date.parse(g.createdAt) && x.time <= now
  );
  if (proposal?.openedAt && proposal.proposer)
    data.push({
      time: proposal.openedAt,
      side: proposal.proposer === "away" ? 0 : 1,
      attempt: true,
    });
  for (const side of ["away", "home"] as const) {
    const time = proposal?.respondedAt?.[side];
    if (time)
      data.push({ time, side: side === "away" ? 0 : 1, attempt: false });
  }
  data.sort((a, b) => a.time - b.time);
  const first = data.find((x) => x.attempt),
    reply =
      first && data.find((x) => x.side !== first.side && x.time >= first.time);
  const details = sides.map((s, i) => {
    const posts = data.filter((x) => x.side === i && x.attempt);
    return (
      s +
      " · " +
      posts.length +
      " scheduling signals" +
      (posts.length ? " · first " + stamp(posts[0].time) + " ET" : "")
    );
  });
  const hrs = (n: number) => Math.max(0, Math.round(n / 360000) / 10);
  if (first)
    details.push(
      sides[first.side] +
        " initiated · " +
        (reply
          ? "response after " + hrs(reply.time - first.time) + "h"
          : "no observed reply in " + hrs(now - first.time) + "h")
    );
  const players = r.players.filter(
    (p) => p.team && sides.some((s) => eq(s, p.team!))
  );
  const ex = (r.extensionRequests || []).filter(
    (e) =>
      e.week === r.currentWeek &&
      players.some((p) => p.id === e.playerId) &&
      (e.status === "pending" ||
        (e.status === "granted" &&
          (!e.grantedUntil || Date.parse(e.grantedUntil) > now)))
  );
  const end = advanceWindowEnd(r.advanceWindow)?.getTime();
  const expired = !!end && now >= end;
  let note = "Keep scheduling";
  if (g.status === "locked")
    note = "Confirm the result or stream before ruling";
  else if (players.some((p) => p.onVacation) || ex.length)
    note = "Review absence or extension first";
  else if (g.scheduledKickoffAt)
    note =
      "Kickoff " +
      stamp(Date.parse(g.scheduledKickoffAt)) +
      " ET · verify attendance";
  else if (!complete || players.length !== 2)
    note = "Incomplete evidence · review manually";
  else if (!expired)
    note =
      first && !reply && now - first.time >= grace * 3600000
        ? "Follow up with " + sides[1 - first.side]
        : "Keep scheduling";
  else if (
    first &&
    !reply &&
    now - first.time >= grace * 3600000 &&
    data.every((e) => e.side === first.side) &&
    data.some(
      (e) => e.attempt && e.time - first.time >= 3600000 && e.time <= end!
    )
  )
    note =
      "Consider a force win for " + sides[first.side] + " after checking DMs";
  else if (first && reply)
    note = "Consider an extension · both coaches responded";
  else if (!data.length) note = "Consider a fair sim after checking DMs";
  else note = "Review manually · limited evidence";
  if (!complete) details.push("History incomplete or account link missing.");
  return {
    game: g.awayTeam + " at " + g.homeTeam,
    thread: g.threadId,
    note,
    details,
  };
}
export function briefing(
  r: Room,
  reviews: Review[],
  open: number,
  issues: number
) {
  const ready = new Set(r.readyPlayerIdsByWeek?.[r.currentWeek] || []);
  const waiting = r.players.filter(
    (p) =>
      p.team &&
      !cpuAt(r, p.team, r.currentWeek) &&
      !isPlayerAccountedFor(p, ready)
  );
  const pending = (r.extensionRequests || []).filter(
    (e) => e.week === r.currentWeek && e.status === "pending"
  );
  const end = advanceWindowEnd(r.advanceWindow);
  const games = openGames(r);
  const body = [
    "**Genesis · " + weekName(r) + "**",
    end
      ? "Advance by " + stamp(end.getTime()) + " ET"
      : r.advanceWindow?.customText || "No fixed deadline",
    "Waiting on RTA · " + (waiting.map((p) => p.team).join(", ") || "None"),
    pending.length +
      " pending extensions · " +
      open +
      " open tickets · " +
      issues +
      " roster checks",
    games.length + " unfinished PvP games",
    ...games.map(
      (g) =>
        g.awayTeam +
        " at " +
        g.homeTeam +
        " — " +
        (reviews.find((x) => x.thread === g.threadId)?.note ||
          g.scheduledKickoffAt ||
          "Unscheduled")
    ),
  ];
  return (
    body.join("\n").slice(0, 1740) +
    "\nhttps://genesiscfb.vercel.app/commissioner#discord-settings"
  );
}
export function newsItems(r: Room, o: Options) {
  const all = finals(r)
    .filter((g) => Number.isFinite(Date.parse(g.settledAt || "")))
    .sort((a, b) => Date.parse(a.settledAt!) - Date.parse(b.settledAt!));
  const seen = new Set<string>();
  let points = 0,
    margin = 0,
    total = 0,
    count = 0;
  return all.flatMap((g) => {
    if (seen.has(g.id)) return [];
    seen.add(g.id);
    const a = g.finalAwayScore!,
      h = g.finalHomeScore!,
      winner = a > h ? g.awayTeam : g.homeTeam;
    const highlights: string[] = [];
    if (
      o.upsets &&
      Math.abs(g.awayLine) >= o.threshold &&
      ((g.awayLine > 0 && a > h) || (g.awayLine < 0 && h > a))
    )
      highlights.push(
        winner + " wins as a " + Math.abs(g.awayLine) + "-point underdog"
      );
    if (o.records && count >= o.recordMinimum) {
      if (Math.max(a, h) > points)
        highlights.push("Most points by one team (" + Math.max(a, h) + ")");
      if (Math.abs(a - h) > margin)
        highlights.push("Largest winning margin (" + Math.abs(a - h) + ")");
      if (a + h > total)
        highlights.push("Highest combined score (" + (a + h) + ")");
    }
    points = Math.max(points, a, h);
    margin = Math.max(margin, Math.abs(a - h));
    total = Math.max(total, a + h);
    count++;
    if (!highlights.length || !thisWeek(r, g)) return [];
    return [
      {
        key: "final-" + g.id,
        at: Date.parse(g.settledAt!),
        title: g.awayTeam + " " + a + " · " + g.homeTeam + " " + h,
        body:
          "**" +
          g.awayTeam +
          " " +
          a +
          " · " +
          g.homeTeam +
          " " +
          h +
          "**\n" +
          highlights.join("\n") +
          "\n" +
          weekName(r) +
          " · Genesis PvP results",
      },
    ];
  });
}
