import { decisions, officialScore, pendingRuling } from "./rulings";
import { applyReview, teamKey, weekNumber, ReviewError } from "./dynasty";
import { buildWeeklyPreview } from "./weeklyPreview";
import { cpuMatch } from "./autopilot";
import { lineWeek, modelReport, reportSummary, scored } from "./modelReport";
import { pendingExtensionRequests, type SeasonData } from "./season";
import type { readSnapshot } from "./readDynasty";
import type { Center } from "./recruiting";
import type { WeeklyAwards } from "./weeklyAwards";
import type { LeagueStats } from "./leagueStats";
import type { News } from "./newsroom";

type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;
type Feeds = {
  center?: Center | null;
  awards?: WeeklyAwards | null;
  stats?: LeagueStats | null;
  news?: News | null;
};
const pair = (a: string, b: string) =>
  [teamKey(a), teamKey(b)].sort().join("/");
export function ungraded(room: SeasonData) {
  return (room.genesisPicks?.matchups ?? [])
    .filter(
      (g) =>
        g.seasonYear === room.seasonYear &&
        lineWeek(g) === room.currentWeek - 1 &&
        !g.cpuOnly &&
        !cpuMatch(room, g) &&
        g.status !== "voided" &&
        !scored(g),
    )
    .map((g) => g.awayTeam + " at " + g.homeTeam);
}
export class AdvancedPeriod extends ReviewError {
  constructor(
    readonly label: string,
    readonly distance: number,
  ) {
    super(
      "Dynasty is already on " +
        label +
        (distance === 1
          ? ". Use Post Advance Check. The previous RTA and ratings have been left alone."
          : ". Reconcile the missing weeks before opening a new one."),
    );
  }
}
export function preAdvance(
  room: SeasonData,
  snap: Snapshot,
  league: number,
  feeds: Feeds = {},
  now = Date.now(),
) {
  const { review, details: d } = buildWeeklyPreview(room, snap, league, now);
  if (d.ahead) throw new AdvancedPeriod(review.week.label, d.ahead);
  const { year, stage, label, syncedAt } = review.week;
  const week = stage - 1;
  const age = now - Date.parse(syncedAt);
  const fresh = age >= -60000 && age <= 3600000;
  const alerts: string[] = [];
  if (!fresh)
    alerts.push(
      "Refresh Dynasty and retry. This sync is stale or has an invalid time.",
    );
  if (!d.verified)
    alerts.push("Verify the roster and schedule before syncing.");
  alerts.push(
    ...review.warnings,
    ...d.issues.map((i) => i.game + " · " + i.reason),
  );
  const people = d.coaches
    .filter((c) => !c.cpuOnly)
    .map((c) => {
      const source = c.roomReady
        ? room.readySourcesByWeek?.[stage]?.[c.id] || "Room"
        : "";
      const rta = [
        source,
        c.eaReady && !c.autoPilot && source !== "In game" ? "In game" : "",
      ]
        .filter(Boolean)
        .join(" + ");
      return {
        team: c.team,
        game: c.game,
        rta,
        hold: c.note,
        ovr: c.ratings?.[0] ?? null,
      };
    });
  const waiting = people.filter((p) => !p.rta && !p.hold);
  if (waiting.length)
    alerts.push("Waiting on " + waiting.map((p) => p.team).join(", ") + ".");
  const holds = people.filter((p) => p.hold);
  if (holds.length)
    alerts.push(
      "Review " +
        holds.map((p) => p.team + " (" + p.hold + ")").join(", ") +
        ".",
    );
  if (pendingExtensionRequests(room).length)
    alerts.push("Resolve pending extensions in RTA.");
  if (d.remaining)
    alerts.push(
      "Missing finals · " +
        d.games
          .filter((g) => !g.final)
          .map((g) => g.away + " at " + g.home)
          .join(", "),
    );
  const matches = (room.genesisPicks?.matchups ?? []).filter(
    (m) =>
      m.seasonYear === year &&
      lineWeek(m) === week &&
      !m.cpuOnly &&
      !cpuMatch(room, m),
  );
  const open = ungraded(room);
  if (open.length)
    alerts.push(
      "Wait for grading or resolve these lines manually · " + open.join(", "),
    );
  for (const m of matches) {
    if (m.status === "voided") continue;
    const title = m.awayTeam + " at " + m.homeTeam;
    const games = d.games.filter(
      (g) =>
        g.kind === "PvP" &&
        pair(g.away, g.home) === pair(m.awayTeam, m.homeTeam),
    );
    if (games.length !== 1) {
      alerts.push("Check the matchup for " + title + ".");
      continue;
    }
    const g = games[0];
    if (pendingRuling(m))
      alerts.push(
        title +
          " · " +
          decisions[m.ruling!.kind] +
          ". Resolve in Commissioner → Rulings.",
      );
    if (scored(m) && !officialScore(m, g.away)) {
      const scores = [m.finalAwayScore, m.finalHomeScore];
      if (teamKey(g.away) !== teamKey(m.awayTeam)) scores.reverse();
      if (g.final !== scores.join("–"))
        alerts.push(
          title +
            " · posted final " +
            scores.join("–") +
            " disagrees with Dynasty. Review before advancing.",
        );
    }
    if (m.watch?.notice || m.watch?.sync || m.pickSyncPending)
      alerts.push("Discord update pending · " + title);
  }
  const games = d.games.map((g) => {
    const lines = matches.filter(
      (m) => pair(m.awayTeam, m.homeTeam) === pair(g.away, g.home),
    );
    const valid = lines.filter((m) => m.status !== "voided");
    if (valid.length > 1)
      alerts.push("Duplicate lines for " + g.away + " at " + g.home + ".");
    const ruling = lines.length === 1 ? lines[0].ruling : undefined;
    const official = officialScore(lines[0], g.away);
    return {
      ...g,
      market: ruling
        ? decisions[ruling.kind] +
          (official
            ? " · Genesis " +
              official.away +
              "–" +
              official.home +
              " (EA shown first)"
            : ruling.winner
              ? " · " + ruling.winner + " wins · bets void"
              : "")
        : g.kind === "CPU"
          ? ""
          : !lines.length
            ? "No line"
            : !valid.length
              ? "Void"
              : scored(valid[0])
                ? "Graded"
                : valid[0].watch?.review
                  ? "Review final"
                  : valid[0].watch?.delayed
                    ? "Delayed"
                    : "Pending",
    };
  });
  const report = modelReport(room).weeks[week];
  const { stats, news, center, awards } = feeds;
  const version = snap.league.data_version;
  const classes =
    center?.fresh &&
    center.version === version &&
    center.season === year &&
    weekNumber(center.classWeek, year) === week
      ? center
      : null;
  const boxes =
    awards?.fresh &&
    awards.version === version &&
    awards.season === year &&
    awards.week === week
      ? awards
      : null;
  const rankings =
    news?.fresh && news.version === version && news.week === week
      ? news.rankings
      : [];
  const statsOk =
    stats && stats.season === year && weekNumber(stats.week, year) === week;
  const coverage = [
    [
      "Team ratings",
      d.ratings +
        " of " +
        d.coaches.length +
        " matched · " +
        d.changed +
        " changed",
    ],
    [
      "Power rankings",
      rankings.length
        ? rankings.length + " schools · #1 " + rankings[0].name
        : null,
    ],
    [
      "Player stats",
      statsOk && stats.players.length
        ? stats.players.length + " players · " + stats.teams.length + " teams"
        : null,
    ],
    [
      "Recruiting",
      classes
        ? classes.ranks.length +
          " classes · " +
          classes.news.filter(
            (e) => weekNumber(e.period, year) === week && e.destination,
          ).length +
          " commitments / signings"
        : null,
    ],
    [
      "Award box scores",
      boxes
        ? [
            boxes.pvp.covered + "/" + boxes.pvp.games + " PvP",
            boxes.cpu.covered + "/" + boxes.cpu.games + " CPU",
          ].join(" · ")
        : null,
    ],
  ].map(([title, value]) => ({ title: title!, value }));
  const verified = fresh && d.verified;
  const canSync =
    verified && !d.coaches.some((c) => c.game === "No confirmed game");
  if (
    report?.excluded &&
    matches.some((m) => m.status !== "voided" && !Number.isFinite(m.awayLine))
  )
    alerts.push("Review incomplete line records.");

  const added = review.rows
    .filter((r) => r.eligible && !r.cpuOnly)
    .map((r) => r.id);
  const summary = {
    year,
    stage,
    label,
    syncedAt,
    version,
    ready: people.filter((p) => p.rta).length,
    total: people.length,
    finals: games.filter((g) => g.final).length,
    scheduled: games.length,
    graded: report?.rows.length ?? 0,
    pending: open.length,
  };
  const data = {
    ...summary,
    people,
    games,
    alerts,
    coverage,
    lines: report ? reportSummary(report) : [],
    saved: canSync,
    added: canSync ? added.length : 0,
    complete: canSync && d.readyToReview && !alerts.length,
    partial:
      d.ratings < d.coaches.length ||
      coverage.some((f) => !f.value) ||
      (!!boxes &&
        [boxes.pvp, boxes.cpu].some(
          (x) => x.waiting || x.review || x.covered + x.voided < x.games,
        )),
  };
  const next = canSync
    ? applyReview(room, review, { ratings: true, schedule: true, ready: added })
    : room;
  return {
    data,
    // Keep individual IDs internal to the same verified commissioner snapshot.
    verified,
    autoIds: d.coaches.filter((c) => c.autoPilot || c.cpuOnly).map((c) => c.id),
    gameReady: d.coaches
      .filter((c) => c.eaReady === true && !c.autoPilot)
      .map((c) => c.id),
    next: canSync
      ? {
          ...next,
          lastWeekReview: {
            ...summary,
            complete: data.complete,
            partial: data.partial,
            coverage,
            games,
            people,
          },
        }
      : room,
  };
}
export type PreAdvance = ReturnType<typeof preAdvance>["data"];
