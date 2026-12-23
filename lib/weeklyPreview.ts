import { cpuAt } from "./autopilot";
import type { Game, GameSide } from "cfb27-dynasty";
import {
  gameLine,
  reviewDynasty,
  ReviewError,
  teamKey,
  weekNumber,
  type WeekGame,
} from "./dynasty";
import {
  formatAdvanceWindow,
  formatWeekLabel,
  type SeasonData,
} from "./season";
import type { readSnapshot } from "./readDynasty";
import { weeklyReport } from "./weeklyReport";

type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;
export type Fixture = WeekGame & {
  kind: "PvP" | "CPU";
  cpu?: "away" | "home";
  override?: boolean;
};
const plain = (s: string) => s.replace(/[<>@\r\n*_|`~]/g, " ").trim();

// Only project forward within one regular season. The original room, including
// its previous check-ins, extensions, lines and reminder settings, stays intact.
export function buildWeeklyPreview(
  room: SeasonData,
  snapshot: Snapshot,
  expected: number,
  now = Date.now(),
  includeNext = false,
) {
  const { league, members, schedule, standings } = snapshot;
  const year = room.seasonYear;
  const period = league.data.current_period;
  const ea = weekNumber(league.data.season_text, year);
  const roomStage = formatWeekLabel(room.currentWeek);
  const roomLabel = room.periodLabel?.trim() || roomStage;
  if (
    !period ||
    period.season !== year ||
    ea === null ||
    ea > 15 ||
    !Number.isInteger(room.currentWeek) ||
    room.currentWeek < 0 ||
    room.currentWeek > 16 ||
    (room.periodLabel?.trim() &&
      roomLabel !== roomStage &&
      (room.currentWeek === 0 ||
        weekNumber(roomLabel, year) !== room.currentWeek - 1))
  ) {
    throw new ReviewError(
      "Room " +
        roomLabel +
        " (" +
        year +
        ") · Dynasty " +
        league.data.season_text +
        ". Review season or stage mapping. Automatic comparisons cover regular-season Weeks 0–15.",
    );
  }
  const stage = ea + 1;
  if (stage < room.currentWeek)
    throw new ReviewError(
      "Dynasty is behind the room (" +
        league.data.season_text +
        " vs " +
        roomLabel +
        "). Wait for a fresh Dynasty sync.",
    );
  const ahead = stage - room.currentWeek;
  const view: SeasonData = ahead
    ? {
        ...room,
        currentWeek: stage,
        periodLabel: null,
        readyPlayerIdsByWeek: { [stage]: [] },
        extensionRequests: [],
        dynastyWeek: undefined,
        advanceWindow: null,
      }
    : room;
  const review = reviewDynasty(
    view,
    formatWeekLabel(stage),
    league,
    members,
    schedule,
    standings,
    expected,
    now,
  );
  const people = members.data.filter(
    (m) => m.user_id >= 0 && m.user_name.trim().toLowerCase() !== "pc-sync-01",
  );
  const mapped = review.rows.filter((r) => r.eaReady !== null);
  const match = (s: GameSide) =>
    mapped.find(
      (r) =>
        teamKey(r.team) === teamKey(s.team) &&
        people.some(
          (m) =>
            m.team_key === s.team_key &&
            m.user_id === s.user_id &&
            teamKey(m.team_name) === teamKey(r.team),
        ),
    );
  const rowsByTeam = new Map(mapped.map((r) => [teamKey(r.team), r]));
  function gamesFor(week: number) {
    const all = new Map<string, Fixture>();
    const conflict = new Set<string>();
    const issues: { game: string; reason: string }[] = [];
    const games = schedule.data.filter(
      (g) =>
        g.season === year &&
        weekNumber(g.displayed_week, year) === week &&
        g.kind !== "cpu_vs_cpu",
    );
    const tracker = (s: GameSide) =>
      members.data.some(
        (m) =>
          m.team_key === s.team_key &&
          m.user_id === s.user_id &&
          m.user_name.trim().toLowerCase() === "pc-sync-01",
      );
    for (const g of games) {
      if (
        g.kind === "user_vs_cpu" &&
        ((tracker(g.away) && g.home.user_id === -1) ||
          (tracker(g.home) && g.away.user_id === -1)) &&
        ![g.away, g.home].some((side) => rowsByTeam.has(teamKey(side.team)))
      )
        continue;
      const a = match(g.away),
        h = match(g.home);
      const ao = cpuAt(room, g.away.team, week + 1),
        ho = cpuAt(room, g.home.team, week + 1);
      if (
        (ao && (ho || g.home.user_id === -1)) ||
        (ho && g.away.user_id === -1)
      )
        continue;
      const kind =
        g.kind === "user_vs_user"
          ? "PvP"
          : g.kind === "user_vs_cpu"
            ? "CPU"
            : null;
      if (
        !kind ||
        !validScore(g) ||
        (kind === "PvP"
          ? !a || !h || a.id === h.id
          : !(
              (a &&
                g.home.user_id === -1 &&
                (ho || !rowsByTeam.has(teamKey(g.home.team)))) ||
              (h &&
                g.away.user_id === -1 &&
                (ao || !rowsByTeam.has(teamKey(g.away.team))))
            ))
      ) {
        const reason = !kind
          ? "Unknown game type"
          : !validScore(g)
            ? "Check score"
            : [g.away, g.home].some((s) =>
                  members.data.some(
                    (m) =>
                      m.team_key === s.team_key &&
                      m.user_name.trim().toLowerCase() === "pc-sync-01",
                  ),
                )
              ? "Sync account"
              : [g.away, g.home].some(
                    (s) =>
                      s.user_id >= 0 &&
                      !people.some((m) => m.team_key === s.team_key),
                  )
                ? "Unassigned team"
                : [g.away, g.home].some(
                      (s) =>
                        s.user_id >= 0 &&
                        !people.some(
                          (m) =>
                            m.team_key === s.team_key &&
                            m.user_id === s.user_id,
                        ),
                    )
                  ? "Coach changed"
                  : [g.away, g.home].some((s) => s.user_id >= 0 && !match(s))
                    ? "Team name mismatch"
                    : "Game type mismatch";
        issues.push({ game: g.away.team + " at " + g.home.team, reason });
        continue;
      }
      const key = [g.away.team_key, g.home.team_key].sort().join("/");
      const item: Fixture = {
        away: a?.team || g.away.team,
        home: h?.team || g.home.team,
        kind: ao || ho ? "CPU" : kind,
        ...(ao || ho ? { override: true } : {}),
        cpu: ao
          ? "away"
          : ho
            ? "home"
            : kind === "CPU"
              ? a
                ? "home"
                : "away"
              : undefined,
        final: g.played ? g.away.score + "–" + g.home.score : null,
      };
      if (conflict.has(key)) continue;
      const existing = all.get(key);
      if (existing && JSON.stringify(item) !== JSON.stringify(existing)) {
        all.delete(key);
        conflict.add(key);
        issues.push({
          game: item.away + " at " + item.home,
          reason: "Conflicting results",
        });
        continue;
      }
      all.set(key, item);
    }
    return {
      games: [...all.values()].sort(
        (a, b) =>
          Number(!!a.final) - Number(!!b.final) ||
          Number(a.kind === "CPU") - Number(b.kind === "CPU") ||
          a.away.localeCompare(b.away),
      ),
      issues,
    };
  }
  const { games, issues } = gamesFor(ea);
  const unresolved = issues.length;
  const pvp = games.filter((g) => g.kind === "PvP");
  review.week.games = pvp;
  review.queue = review.queue.filter((g) =>
    pvp.some((p) => p.home === g.home && p.away === g.away && !p.final),
  );
  const remaining = games.filter((g) => !g.final);
  const coaches = review.rows.map((r) => {
    const player = room.players.find((p) => p.id === r.id)!;
    const game = games.find((g) => g.away === r.team || g.home === r.team);
    const old = [
      player.overallRating,
      player.offenseRating,
      player.defenseRating,
    ];
    const changed = !!r.ratings?.some((value, i) => value !== old[i]);
    const person = people.find((m) => teamKey(m.team_name) === teamKey(r.team));
    const bye =
      !game &&
      r.eaReady !== null &&
      [person?.opponent, person?.game_result].some((s) =>
        /^(bye|bye week|open date)$/i.test(s?.trim() ?? ""),
      );
    return {
      ...r,
      changed,
      previousOverall: player.overallRating,
      game: r.cpuOnly
        ? "CPU*"
        : game
          ? (game.home === r.team ? "vs " + game.away : "at " + game.home) +
            (game.final ? " · Final" : " · " + game.kind)
          : bye
            ? "Bye"
            : "No confirmed game",
      waiting: !r.note && !r.roomReady && r.eaReady === false,
    };
  });
  const uncertain = coaches.filter((c) => c.game === "No confirmed game");
  if (uncertain.length)
    review.warnings.push(
      "No confirmed game or bye for " +
        uncertain.map((c) => c.team || "unassigned team").join(", ") +
        ".",
    );
  const summary = weeklyReport(review);
  const waiting = coaches.filter((r) => r.waiting);
  const mappedCount = mapped.length;
  const unmatched = people.length - mappedCount;
  const projected = summary.ready + summary.additions;
  const activeCount = coaches.filter((c) => !c.cpuOnly).length;
  const verified =
    unresolved === 0 &&
    mappedCount === coaches.length &&
    !unmatched &&
    (games.length > 0 || coaches.every((r) => r.cpuOnly || r.game === "Bye"));
  if (unresolved)
    review.warnings.push(
      unresolved +
        " schedule entries need review. They’re excluded from confirmed games.",
    );
  if (!games.length && !verified)
    review.warnings.push(
      "No confirmed games for this week. Check the game list before advancing.",
    );
  const active = remaining.length;
  const readyToReview =
    verified &&
    active === 0 &&
    !summary.holds &&
    projected === activeCount &&
    !uncertain.length;
  const advance = view.advanceWindow
    ? plain(formatAdvanceWindow(view.advanceWindow))
    : "";
  const name = "Genesis Dynasty · " + year + " · Week " + ea;
  const recap = ea > 0 ? gamesFor(ea - 1).games.filter((g) => g.final) : [];
  const bullets = (list: Fixture[]) =>
    list.map(
      (g) =>
        "• " +
        plain(gameLine(g)) +
        " (" +
        (g.override ? "CPU\\*" : g.kind) +
        ")",
    );
  const message = (lines: string[]) => lines.filter(Boolean).join("\n");
  const caution = verified
    ? ""
    : "Some results or team matches need commissioner review.";
  const asOf =
    "Dynasty snapshot · <t:" +
    Math.floor(Date.parse(review.week.syncedAt) / 1000) +
    ":R>";
  const drafts = {
    recap: recap.length
      ? message([
          "**Genesis Dynasty · " +
            year +
            " · Week " +
            (ea - 1) +
            " confirmed finals**",
          ...bullets(recap),
          asOf,
        ])
      : "",
    reminder: message([
      "**" + name + "**",
      projected +
        " of " +
        activeCount +
        (ahead ? " ready for this week" : " ready across EA and RTA"),
      advance ? "Advance window · " + advance : "",
      waiting.length
        ? "Waiting on " + waiting.map((r) => plain(r.team)).join(", ")
        : "",
      summary.holds
        ? summary.holds +
          (summary.holds === 1
            ? " coach needs commissioner review"
            : " coaches need commissioner review")
        : "",
      caution,
      active
        ? "**Remaining games**"
        : readyToReview
          ? "All check-ins and scheduled games are complete."
          : "",
      ...bullets(remaining),
      asOf,
    ]),
    announcement: message([
      "**Genesis Dynasty · " + year + "**",
      "Week " +
        ea +
        " is open. Check in when your game and recruiting are finished.",
      advance ? "Advance window · " + advance : "",
      pvp.length ? "**Head-to-head matchups**" : "",
      ...bullets(pvp),
      pvp.some((g) => !g.final)
        ? "Coordinate kickoff in Discord. Away coaches stream."
        : "",
      caution,
    ]),
    results: message([
      "**" + name + " · Results**",
      ...bullets(games.filter((g) => g.final)),
      asOf,
      caution,
    ]),
  };
  const details = {
    roomLabel,
    ahead,
    advance,
    games,
    recap,
    remaining: active,
    unresolved,
    issues,
    verified,
    readyToReview,
    eaReady: coaches.filter((c) => c.eaReady).length,
    matched: mappedCount,
    ratings: coaches.filter((c) => c.ratings).length,
    changed: coaches.filter((c) => c.changed).length,
    coaches,
    drafts,
  };
  return {
    review,
    summary: {
      ...summary,
      draft: drafts.reminder,
      finals: games.length - active,
    },
    details,
    ...(includeNext && !ahead && ea < 15 ? { lookahead: gamesFor(ea + 1) } : {}),
  };
}
function validScore(g: Game) {
  return (
    typeof g.played === "boolean" &&
    !!g.home.team &&
    !!g.away.team &&
    g.away.team_key !== g.home.team_key &&
    (!g.played ||
      ([g.away.score, g.home.score].every(
        (n) => Number.isInteger(n) && n >= 0,
      ) &&
        g.away.score !== g.home.score))
  );
}
export type WeeklyView = ReturnType<typeof buildWeeklyPreview>;
