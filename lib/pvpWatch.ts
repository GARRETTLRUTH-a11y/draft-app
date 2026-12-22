import type { SeasonData, GenesisPickMatchup as Match } from "./season";
import type { Stream } from "./pvpStream";
import type { readSnapshot } from "./readDynasty";
import { buildWeeklyPreview } from "./weeklyPreview";
import { teamKey, weekNumber } from "./dynasty";
import { settleGenesisMatchupByScore } from "./genesisPicks";
import { thisWeek } from "./playerWeek";

const minute = 60000;
type Result = { key: number; away: number; home: number; updated: number };
export type Watch = {
  stream?: { at: number; url: string };
  since: number;
  kickoffSince?: number;
  observed?: number;
  candidate?: Result & { first: number };
  nextAsk?: number;
  delayed?: boolean;
  review?: boolean;
  sync?: boolean;
  notice?: {
    kind: "Twitch" | "YouTube" | "kickoff" | "final" | "ask";
    at: number;
    lease?: number;
  };
};
export type Observation = "review" | { unplayed: number } | Result;
export function verifiedResults(
  room: SeasonData,
  snap: Awaited<ReturnType<typeof readSnapshot>>,
  league: number,
  now: number,
) {
  const { review, details } = buildWeeklyPreview(room, snap, league, now);
  const age = now - Date.parse(review.week.syncedAt);
  if (
    !details.verified ||
    details.ahead ||
    !(age >= -minute && age <= 60 * minute)
  )
    throw Error("Waiting for current Dynasty week");
  return (m: Match): Observation | undefined => {
    if (!thisWeek(room, m)) return;
    const teams = [m.awayTeam, m.homeTeam];
    const game = details.games.filter(
      (g) =>
        g.kind === "PvP" && teams.includes(g.away) && teams.includes(g.home),
    );
    if (game.length !== 1) return;
    const exact = snap.schedule.data.filter(
      (g) =>
        g.season === room.seasonYear &&
        weekNumber(g.displayed_week, g.season) === room.currentWeek - 1 &&
        g.kind === "user_vs_user" &&
        teamKey(g.away.team) === teamKey(game[0].away) &&
        teamKey(g.home.team) === teamKey(game[0].home),
    );
    if (exact.length !== 1) return "review";
    const g = exact[0];
    if (!g.played) return { unplayed: g.key };
    const updated = Date.parse(g.updated_at);
    const coaches = review.rows.filter((row) => teams.includes(row.team));
    if (
      !Number.isSafeInteger(g.key) ||
      !Number.isFinite(updated) ||
      updated > now + minute ||
      coaches.length !== 2 ||
      coaches.some((c) => c.autoPilot) ||
      [g.away.score, g.home.score].some((s) => s > 255) ||
      [g.result, ...coaches.map((c) => c.result)].some((s) =>
        /force[ds]?[\s_-]*(win|loss|w\b|l\b)|\b(sim|simmed|simulation|auto[ -]?sim|disconnect\w*|restart\w*|forfeit\w*)\b/i.test(
          s,
        ),
      )
    )
      return "review";
    const swap = game[0].away !== m.awayTeam;
    return {
      key: g.key,
      away: swap ? g.home.score : g.away.score,
      home: swap ? g.away.score : g.home.score,
      updated,
    };
  };
}
export function patchMatch(room: SeasonData, m: Match): SeasonData {
  const ledger = room.genesisPicks!;
  return {
    ...room,
    genesisPicks: {
      ...ledger,
      matchups: ledger.matchups.map((item) => (item.id === m.id ? m : item)),
    },
  };
}

// A confirmed result replaces one matchup in the ledger. Balances are derived
// from that ledger, so repeating the same timer cannot award a second win.
export function advanceWatch(
  room: SeasonData,
  m: Match,
  now: number,
  stream: Stream | null,
  observation?: Observation,
) {
  if (
    !thisWeek(room, m) ||
    m.ruling ||
    !["open", "locked"].includes(m.status) ||
    !Number.isFinite(Date.parse(m.createdAt))
  )
    return room;
  const w: Watch = { ...m.watch, since: m.watch?.since ?? now };
  if (m.status === "open") w.kickoffSince ??= now;
  if (stream?.url && !w.delayed) w.stream = { url: stream.url, at: stream.at };
  const next = { ...m, watch: w };
  const kickoff =
    m.autoLockAtKickoff === false
      ? NaN
      : Date.parse(m.scheduledKickoffAt || "");
  if (next.status === "open" && (stream || kickoff <= now)) {
    const scheduled = kickoff <= now && (!stream || kickoff <= stream.at);
    next.status = "locked";
    next.lockedAt = new Date(scheduled ? kickoff : stream!.at).toISOString();
    w.notice = { kind: scheduled ? "kickoff" : stream!.provider, at: now };
  }
  if (w.delayed) return room;
  if (observation && observation !== "review" && "unplayed" in observation) {
    if (w.candidate) w.review = true; // A final disappeared. A restart needs human review.
    if (w.observed != null && w.observed !== observation.unplayed)
      w.review = true;
    w.observed = observation.unplayed;
    delete w.candidate;
  } else if (observation && !w.delayed && !w.review) {
    const result = observation === "review" ? null : observation;
    // Never backfill a final from a game that already ended before rollout.
    if (next.status === "open") {
      next.status = "locked";
      next.lockedAt = new Date(now).toISOString();
      w.sync = true;
    }
    if (
      !result ||
      (w.observed != null && w.observed !== result.key) ||
      (w.observed == null && result.updated < w.since) ||
      result.updated < Date.parse(m.createdAt)
    ) {
      delete w.candidate;
      w.review = true;
    } else if (!w.candidate) {
      w.candidate = { ...result, first: now };
    } else if (
      w.candidate.key !== result.key ||
      w.candidate.away !== result.away ||
      w.candidate.home !== result.home
    ) {
      delete w.candidate;
      w.review = true;
    } else if (
      now - w.candidate.first >= 2 * minute &&
      now - w.candidate.first < 15 * minute
    ) {
      const settled = settleGenesisMatchupByScore(
        room,
        m.id,
        result.away,
        result.home,
        new Date(now).toISOString(),
      );
      if ("error" in settled) return room;
      delete w.candidate;
      w.sync = true;
      w.notice = { kind: "final", at: now };
      return patchMatch(settled.seasonData, {
        ...settled.matchup,
        lockedAt: next.lockedAt,
        gradedBy: "dynasty",
        watch: w,
      });
    } else if (now - w.candidate.first >= 15 * minute) w.candidate.first = now;
  }
  if (w.review) delete w.candidate;
  if (w.candidate && now - w.candidate.first >= 15 * minute && !observation)
    delete w.candidate;
  if (
    next.status === "locked" &&
    !w.delayed &&
    !w.candidate &&
    !next.resultPromptSentAt &&
    !w.notice &&
    now >= (w.nextAsk ?? Date.parse(next.lockedAt || "") + 60 * minute)
  ) {
    w.notice = { kind: "ask", at: now };
    next.resultPromptSentAt = new Date(now).toISOString();
  }
  if (next.status !== m.status) w.sync = true;
  if (m.watch && JSON.stringify(m) === JSON.stringify(next)) return room;
  return patchMatch(room, next);
}

export function respondToPrompt(
  room: SeasonData,
  m: Match,
  action: string,
  token: string,
  now: number,
) {
  if (
    !thisWeek(room, m) ||
    m.ruling ||
    m.status !== "locked" ||
    !m.watch ||
    (!m.resultPromptSentAt && (action === "wait" || m.watch.nextAsk != null)) ||
    String(Date.parse(m.resultPromptSentAt || m.lockedAt || "")) !== token ||
    !["wait", "delay", "resume"].includes(action) ||
    !!m.watch.delayed !== (action === "resume")
  )
    return null;
  const watch = { ...m.watch };
  if (watch.notice?.kind === "ask") delete watch.notice;
  if (action === "delay") {
    watch.delayed = true;
    if (watch.candidate) watch.review = true;
    delete watch.candidate;
    return patchMatch(room, { ...m, watch });
  }
  watch.delayed = false;
  watch.nextAsk = now + (action === "wait" ? 30 : 60) * minute;
  return patchMatch(room, { ...m, watch, resultPromptSentAt: undefined });
}
