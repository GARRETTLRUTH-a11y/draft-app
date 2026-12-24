import {nationalBoard} from "../lib/warRoom.ts";
import {weeklyText} from "../lib/weeklyText.ts";
import {weeklyEdition} from "../lib/weeklyEdition.ts";
import { readInsights } from "../lib/readInsights.ts";
import { preAdvance } from "../lib/preAdvance.ts";
import { modelReport, reportSummary } from "../lib/modelReport.ts";
import { buildGenesisLine } from "../lib/genesisLines.ts";
import { coachForm, lineEvidence } from "../lib/lineForm.ts";
import { weekNumber, teamKey } from "../lib/dynasty.ts";
import { cpuAt } from "../lib/autopilot.ts";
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

  console.log("Genesis advance probe calendar", JSON.stringify({
    raw: source.league.data.season_text, display: snap.league.data.season_text,
    syncedAt: snap.league.data.last_sync_at
  }));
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
  await check("recruiting coverage", async () => {
    const feed = await source.api.listRecruits({type:"recruits", committed:false, stars:"4,5"});
    const rows = nationalBoard(source.league, feed, room.seasonYear);
    return {
      current: feed.period.id === source.league.data.current_period.id,
      total: rows.length,
      rankedSchools: rows.filter(r=>r.schools.some(s=>s.name)).length,
      influence: rows.filter(r=>r.schools.some(s=>s.influence !== null)).length,
      weeklyGains: rows.filter(r=>r.schools.some(s=>s.gain !== null)).length,
      hometowns: rows.filter(r=>r.home && r.state).length,
      unsignedOfferFields: [...new Set(feed.data.flatMap(r=>Object.keys(r).filter(k=>/offer|pipeline/i.test(k))))],
    };
  });
  await check("insights",async()=>{
    const team=room.players.find(p=>p.team==="Baylor")?.team||room.players.find(p=>p.team)?.team
    const d=await readInsights(source,team,room.seasonYear)
    return {roster:d.athletes.length,history:d.athletes.filter(a=>a.history.length).length,grades:d.grades.length,targets:d.prospects.filter(r=>r.target).length,comparisons:d.prospects.filter(r=>r.rivals.length).length}
  })
  await check("weekly model", () => {
    const r = modelReport(room);
    const prev = r.weeks[r.current - 1];
    return {
      season: r.year,
      current: r.current,
      graded: r.season.rows.length,
      priced: r.season.sample,
      previous: prev ? reportSummary(prev) : [],
      pending: r.weeks[r.current]?.pending,
    };
  });
  await check("pre-advance", () => {
    const { data } = preAdvance(room, snap, league);
    return {
      week: data.label,
      ready: data.ready,
      total: data.total,
      finals: data.finals,
      games: data.scheduled,
      graded: data.graded,
      pending: data.pending,
      verified: data.saved,
      alerts: data.alerts.length,
    };
  });
  await check("CPU", () => {
    const report = buildWeeklyPreview(room, snap, league);
    return {
      active: room.players.filter((p) => cpuAt(room, p.team, room.currentWeek))
        .length,
      verified: report.details.verified,
      reclassified: report.details.games.filter((g) => g.override).length,
      affectedLines: room.genesisPicks?.matchups.filter((m) => m.cpuOnly)
        .length,
    };
  });
  // Replay each settled game using only earlier results. Team ratings are a
  // current snapshot, so these errors are diagnostic, not a historical quote.
  await check("spread audit", () => {
    const ev = lineEvidence(room, snap);
    const prior = lineEvidence(room, undefined, 0);
    // Isolate the coach signal across prior seasons. The order of home/away
    // and historical rosters is not guaranteed for archived Discord results.
    const archive = [];
    for (const g of prior.games) {
      if (g.week === null) continue;
      const training = lineEvidence(
        {
          ...room,
          seasonYear: g.year,
          players: [],
          genesisPicks: {
            matchups: (room.genesisPicks?.matchups ?? []).filter(
              (m) => m.status === "voided",
            ),
          },
          genesisHistory: {
            ...room.genesisHistory,
            games: room.genesisHistory.games.filter(
              (h) => h.playerA && h.playerB && h.gameType === "pvp",
            ),
          },
        },
        undefined,
        g.week,
      );
      const form = coachForm(training, g.a, g.b);
      const estimate = Math.max(
        -18,
        Math.min(18, form.gap + form.shared + form.direct),
      );
      archive.push({ actual: g.actual, estimate });
    }
    const rows = [];
    const seen = new Set();
    for (const m of room.genesisPicks?.matchups ?? []) {
      const w =
        m.seasonWeek != null
          ? m.seasonWeek - 1
          : weekNumber(m.stage || "", m.seasonYear);
      const key = [
        w,
        ...[teamKey(m.awayTeam), teamKey(m.homeTeam)].sort(),
      ].join("/");
      if (
        m.status !== "settled" ||
        m.cpuOnly ||
        m.seasonYear !== room.seasonYear ||
        w === null ||
        w < 0 ||
        w >= room.currentWeek - 1 ||
        !Number.isFinite(m.awayLine) ||
        !Number.isInteger(m.finalAwayScore) ||
        !Number.isInteger(m.finalHomeScore) ||
        m.finalAwayScore === m.finalHomeScore ||
        seen.has(key) ||
        [m.awayTeam, m.homeTeam].some(
          (t) =>
            cpuAt(room, t, w + 1) || !room.players.some((p) => p.team === t),
        )
      )
        continue;
      seen.add(key);
      const next = buildGenesisLine(
        room,
        m.awayTeam,
        m.homeTeam,
        m.neutral,
        snap,
        w,
      );
      const margin = m.finalAwayScore - m.finalHomeScore;
      rows.push({
        actual: margin,
        posted: -m.awayLine,
        next: next.calculation.finalAwayMargin,
        prior: next.historyGamesUsed,
      });
    }
    const error = (estimate, sample = rows) =>
      sample.length
        ? Number(
            (
              sample.reduce(
                (sum, r) => sum + Math.abs(r.actual - estimate(r)),
                0,
              ) / sample.length
            ).toFixed(2),
          )
        : null;
    return {
      historicalCoachOnly: {
        n: archive.length,
        even: error(() => 0, archive),
        model: error((r) => r.estimate, archive),
      },
      pvp: ev.games.length,
      priorSeasons: prior.games.length,
      coaches: new Set(ev.games.flatMap((g) => [g.a, g.b])).size,
      settled: rows.length,
      withHistory: rows.filter((r) => r.prior > 0).length,
      mae: {
        even: error(() => 0),
        posted: error((r) => r.posted),
        new: error((r) => r.next),
      },
    };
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
      const news=buildNews(room,snap,league);
      const report=weeklyEdition(news,center,null,true,true);
      const texts=weeklyText("Week "+news.week, news.season, report,card);
      console.log("Genesis advance probe plain text",JSON.stringify({
        sizes:texts.map(t=>t.length),weekly:!!report,recap:!!card,
        games:stories.games.length, outlooks:stories.games.flatMap(g=>g.next).length,
        classes:card.fields.find(f=>f.name.startsWith("Top 10"))?.value.match(/^\d+\. /gm)?.length??0,
        commits:card.fields.filter(f=>f.name.includes("Hard Commits")).flatMap(f=>f.value.split("\n")).filter(line=>line.includes(" commits to ")||line.includes(" flips from ")).length
      }));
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
    console.log("Genesis rulings in history", h.rulings.length, "decisions", h.games.filter(g => !!g.ruling).length, "annotated games");
    return [h.apiYears, h.games.length, h.titles.length, h.awards.length];
  });
  return snap;
}
