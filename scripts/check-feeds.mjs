import { seedHouston, cpuAt } from "../lib/autopilot.ts";
import { buildWeeklyPreview } from "../lib/weeklyPreview.ts";
import { createHash } from "node:crypto";
import { sportsCenterEdition } from "../lib/sportsCenterCard.ts";
import { bonusFeed } from "../lib/bonusFeed.ts";
import { bettingReport } from "../lib/bonusBook.ts";
import { readPrograms } from "../lib/programs.ts";
import { gameDay } from "../lib/gameDay.ts";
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
  await check("CPU", () => {
    const prospective = seedHouston(room);
    const report = buildWeeklyPreview(prospective, snap, league);
    return [
      cpuAt(room, "Houston", room.currentWeek),
      cpuAt(prospective, "Houston", room.currentWeek),
      report.details.verified,
      report.details.games.filter((g) => g.override).length,
      prospective.genesisPicks?.matchups.filter((m) => m.cpuOnly).length,
    ];
  });
  await check("rankings", () => {
    const n = buildNews(room, snap, league);
    return [
      n.rankings.length,
      n.mismatches,
      n.issues.involvedGenesis,
      n.rankings.filter((t) => t.voidAdjusted).length,
    ];
  });
  let center = null;
  await check("recruiting", async () => {
    const d = buildCenter(await recruitingFrom(source), room, league);
    center = d;
    await check("classes", () =>
      d.tables.map((t) => [
        t.week,
        t.rows.length,
        t.rows.filter((r) => r.change !== null).length,
      ]),
    );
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
    const a = await readWeeklyAwards(source, snap, room, league, center);
    // Verify a local preview against the live renderer without logging league content.
    await check("SportsCenter", () => {
      const edition = sportsCenterEdition(
        buildNews(room, snap, league),
        a,
        center,
      );
      if (!edition) return ["pending"];
      const { card, stories } = edition;
      return [
        a.week,
        stories.games.length,
        card.fields.length,
        createHash("sha256").update(JSON.stringify(card)).digest("hex"),
      ];
    });
    return [
      a.week,
      ...[a.pvp, a.cpu].map((d) => [
        d.games,
        d.covered,
        d.review,
        d.voided,
        d.waiting,
        d.offense.length,
        d.defense.length,
      ]),
    ];
  });
  await check("betting coverage", async () => {
    const feed = await bonusFeed(room, source, league);
    const report = bettingReport(
      room,
      { id: "sample", team: feed.board.teams[0].name },
      feed,
    );
    return [
      report.synced,
      report.splits.length,
      report.standings.length,
      report.options.length,
      feed.watch.length,
      report.futuresOpen,
    ];
  });
  await check("program coverage", async () => {
    const d = await readPrograms(
      source,
      snap,
      buildTeams(room, snap, league),
      null,
    );
    const rows = d.schools.flatMap((s) => s.players);
    return [
      d.schools.length,
      rows.length,
      rows.filter((p) => p.track.length).length,
      rows.filter((p) => p.gain != null).length,
      rows.filter((p) => p.previous.length).length,
      d.schools.filter((s) => s.grades.length).length,
      d.schools.filter((s) => s.nil).length,
      rows.filter((p) => p.impact > 0).length,
    ];
  });
  await check("game reports", async () => {
    const b = buildTeams(room, snap, league);
    const d = await gameDay(
      source,
      snap,
      room,
      league,
      null,
      Math.max(0, b.week - 1),
    );
    return [
      d.week,
      d.games.length,
      d.games.filter((g) => g.info).length,
      d.games.filter((g) => g.info?.periods).length,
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
