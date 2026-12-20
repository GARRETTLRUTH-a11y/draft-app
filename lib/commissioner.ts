import { buildNews, type Edition } from "./newsroom";
import { createHash } from "node:crypto";
import { buildWeeklyPreview } from "./weeklyPreview";
import { buildBook } from "./bookSnapshot";
import { buildCenter, type Poll } from "./recruiting";
import { announcements, type Drafts } from "./sportsbook";
import { ReviewError } from "./dynasty";
import type { SeasonData } from "./season";
import type { readSnapshot } from "./readDynasty";
import type { recruitingFeeds } from "./readRecruiting";
import type { Pauses } from "./previewControls";
import type { Background } from "./weeklyHistory";

type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;
type Recruits = Awaited<ReturnType<typeof recruitingFeeds>>;
export type Channel = "Newsroom" | "Weekly" | "Recruiting" | "Sportsbook";
export type Draft = {
  id: string;
  channel: Channel;
  title: string;
  text: string;
};
export type Monitor = {
  pauses: Pauses | null;
  weekly: Background | null;
  recruiting: Poll | null;
  sportsbook: Drafts | null;
  newsroom?: Edition | null;
};
export function draft(channel: Channel, title: string, text: string): Draft {
  // Only this content fingerprint goes into the local review log. A score or
  // wording change brings a previously reviewed draft back for inspection.
  return {
    channel,
    title,
    text,
    id: createHash("sha256")
      .update([channel, title, text].join("\n"))
      .digest("hex"),
  };
}
function attempt<T>(build: () => T) {
  try {
    return { data: build(), error: "" };
  } catch (e) {
    return {
      data: null,
      error:
        e instanceof ReviewError
          ? e.message
          : "Feed unavailable. Refresh to retry.",
    };
  }
}
export function commissionerOverview(
  room: SeasonData,
  league: number,
  snap: Snapshot | null,
  raw: Recruits | null,
  monitor: Monitor,
  now = Date.now(),
) {
  const { seasonYear: season } = room;
  const valid = (r: Snapshot | Recruits | null) =>
    r?.league.league_id === league &&
    r.league.data.league_id === league &&
    r.league.data.current_period?.season === season;
  const info = valid(snap)
    ? snap!.league.data
    : valid(raw)
      ? raw!.league.data
      : null;
  const history =
    monitor.weekly?.latest.year === season ? monitor.weekly : null;
  const poll =
    monitor.recruiting?.season === season ? monitor.recruiting : null;
  const lastBook =
    monitor.sportsbook?.season === season ? monitor.sportsbook : null;
  const drafts: Draft[] = [];
  const weekly = attempt(() => {
    if (!snap) throw Error();
    const {
      details: d,
      review,
      summary,
    } = buildWeeklyPreview(room, snap, league, now);
    const { reminder, announcement, results, recap } = d.drafts;
    drafts.push(draft("Weekly", "Readiness reminder", reminder));
    if (d.verified) drafts.push(draft("Weekly", "Week opening", announcement));
    if (summary.finals)
      drafts.push(draft("Weekly", "Current results", results));
    if (recap) drafts.push(draft("Weekly", "Previous week recap", recap));
    return {
      label: review.week.label,
      roomLabel: d.roomLabel,
      ahead: d.ahead,
      advance: d.advance,
      ready: summary.ready + summary.additions,
      total: d.coaches.length,
      roomReady: summary.ready,
      additions: summary.additions,
      verified: d.verified,
      canReview: d.readyToReview,
      remaining: d.remaining,
      games: d.games.length,
      finals: summary.finals,
      issues: d.issues,
      waiting: d.coaches.filter((c) => c.waiting).map((c) => c.team),
      holds: d.coaches
        .filter((c) => c.note)
        .map((c) => ({ team: c.team, reason: c.note })),
      unknown: d.coaches
        .filter((c) => c.game === "No confirmed game")
        .map((c) => c.team),
      pendingGames: d.games
        .filter((g) => !g.final)
        .map((g) => ({ away: g.away, home: g.home, kind: g.kind })),
      warnings: review.warnings,
    };
  });
  const recruiting = attempt(() => {
    if (!raw) throw Error();
    const c = buildCenter(raw, room, league, now);
    if (snap && c.version !== snap.league.data_version)
      throw new ReviewError(
        "Recruiting changed during this check. Refresh to compare matching data.",
      );
    const alerts = poll && poll.version <= c.version ? poll.alerts : [];
    if (c.fresh) {
      drafts.push(draft("Recruiting", "Weekly roundup", c.digest));
      for (const a of alerts)
        drafts.push(draft("Recruiting", a.kind + " · " + a.period, a.body));
    }
    return {
      fresh: c.fresh,
      boardWeek: c.boardWeek,
      commits: c.commitCount,
      battles: c.battles,
      alerts: alerts.length,
      schools: c.schools.length,
    };
  });
  const edition = monitor.newsroom?.season === season ? monitor.newsroom : null;
  const newsroom = attempt(() => {
    if (!snap) throw Error();
    const current = buildNews(room, snap, league, now);
    const stories =
      edition?.version === current.version &&
      edition.week === current.week &&
      JSON.stringify(edition.stories) === JSON.stringify(current.stories)
        ? edition.stories
        : current.stories;
    for (const item of stories)
      drafts.push(draft("Newsroom", item.title, item.text));
    return {
      leader: current.rankings[0]?.name,
      stories: stories.length,
      upsets: current.upsets.length,
      provisional: !!current.mismatches,
      fresh: current.fresh,
    };
  });
  const sportsbook = attempt(() => {
    if (!snap) throw Error();
    const b = buildBook(room, snap, league, now);
    const games = b.events.filter((g) => g.week === b.week);
    for (const msg of announcements(b).messages) {
      const line = msg.split("\n")[1] || "Game update";
      drafts.push(draft("Sportsbook", line, msg));
    }
    return {
      fresh: b.fresh,
      games: games.length,
      priced: games.filter((g) => g.line).length,
      missing: games
        .filter((g) => g.status === "scheduled" && !g.kickoff)
        .map((g) => g.away.name + " at " + g.home.name),
      review: games.filter((g) => g.status === "review").length,
      finals: b.events.filter((g) => g.score).length,
    };
  });
  return {
    season,
    period: info?.current_period?.season_text ?? "",
    syncedAt: info?.last_sync_at ?? null,
    checkedAt: now,
    weekly,
    newsroom,
    recruiting,
    sportsbook,
    drafts,
    pauses: monitor.pauses,
    last: {
      newsroom: edition?.checkedAt ?? null,
      weekly: history?.latest.checkedAt ?? null,
      recruiting: poll?.checkedAt ?? null,
      sportsbook: lastBook?.checkedAt ?? null,
    },
    previous: history?.prior ?? null,
  };
}
export type Overview = ReturnType<typeof commissionerOverview>;
