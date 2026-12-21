import { buildBook } from "../lib/bookSnapshot.ts";
import { weekNumber } from "../lib/dynasty.ts";
import { readWeeklyAwards } from "../lib/weeklyAwards.ts";
import { readStats } from "../lib/memberReports.ts";
import { buildTeams } from "../lib/teamDashboard.ts";
// Read-only release check. Report aggregate coverage, never credentials or names.
import { connectDynasty, snapshotFrom } from "../lib/readDynasty.ts";
import { recruitingFrom } from "../lib/readRecruiting.ts";
import { buildCenter } from "../lib/recruiting.ts";
import { buildNews } from "../lib/newsroom.ts";
import { historySource } from "../lib/historySource.ts";
import { leagueHistory } from "../lib/leagueHistory.ts";
export async function checkFeeds(room, env) {
  const league = Number(env.GENESIS_LEAGUE_ID);
  const source = await connectDynasty(league, env.DYNASTY_API_KEY.trim());
  const snap = await snapshotFrom(source, true);

  const check = async (name, fn) => {
    try {
      console.log("Genesis member " + name, JSON.stringify(await fn()));
    } catch (e) {
      console.log(
        "Genesis member " + name + " unavailable",
        e.status ?? e.name,
      );
    }
  };
  await check("rankings", () => {
    const n = buildNews(room, snap, league);
    return [n.rankings.length, n.mismatches, n.issues.involvedGenesis];
  });
  await check("recruiting", async () => {
    const d = buildCenter(await recruitingFrom(source), room, league);
    return [
      d.rows.length,
      d.ranks.length,
      d.news.length,
      d.news
        .map((e) => e.kind)
        .reduce((n, k) => ({ ...n, [k]: (n[k] || 0) + 1 }), {}),
      d.boardWeek,
      d.classWeek,
      d.week,
    ];
  });
  await check("weekly awards", async () => {
    const a = await readWeeklyAwards(source, snap, room, league, null);
    const b = buildBook(room, snap, league);
    const flags = b.events
      .filter(
        (e) =>
          e.week === a.week && (e.status === "review" || e.status === "void"),
      )
      .map((e) => e.status);
    const checks = snap.schedule.data
      .filter(
        (g) =>
          g.kind === "user_vs_user" &&
          g.played &&
          weekNumber(g.displayed_week, a.season) === a.week,
      )
      .map(
        (g) =>
          [g.away, g.home].filter((t) =>
            snap.members.data.some(
              (m) =>
                m.user_id === t.user_id &&
                m.team_key === t.team_key &&
                m.user_name.toLowerCase() !== "pc-sync-01",
            ),
          ).length,
      );
    console.log(
      "Genesis member previous PvP coverage",
      JSON.stringify({ flags, checks }),
    );
    if (a.current !== a.week) {
      const current = await readWeeklyAwards(
        source,
        snap,
        room,
        league,
        null,
        a.current,
      );
      console.log(
        "Genesis member active week",
        JSON.stringify([
          current.week,
          ...[current.pvp, current.cpu].map((d) => [
            d.games,
            d.covered,
            d.review,
            d.waiting,
            d.offense.length,
            d.defense.length,
          ]),
        ]),
      );
    }
    return [
      a.week,
      ...[a.pvp, a.cpu].map((d) => [
        d.games,
        d.covered,
        d.review,
        d.waiting,
        d.offense.length,
        d.defense.length,
      ]),
    ];
  });
  await check("leaders", async () => {
    const data = await readStats(source, buildTeams(room, snap, league));
    return [
      data.teams.length,
      data.players.length,
      data.heisman.length,
      data.players.filter((r) => r.stats.passYards).length,
    ];
  });
  await check("history", async () => {
    const h = leagueHistory(
      room,
      snap,
      await historySource(source, snap.schedule, snap.standings),
      league,
    );
    return [h.apiYears, h.games.length, h.titles.length, h.awards.length];
  });
}
