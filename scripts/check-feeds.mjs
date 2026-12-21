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
    return [
      n.rankings.length,
      n.mismatches,
      n.issues.involvedGenesis,
      n.rankings.filter((t) => t.voidAdjusted).length,
    ];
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
  const season = snap.schedule.season;
  const api = source.api;
  await check("programs", async () => {
    const count = async (p, more) => {
      try {
        const r = await p;
        return [
          r.data.length,
          r.data_version === source.league.data_version,
          r.season || r.period?.season,
          more?.(r.data),
        ];
      } catch (e) {
        return e.status || "absent";
      }
    };
    const roster = await count(
      api.listRosters({ season }),
      (rows) => new Set(rows.map((r) => r.team_key)).size,
    );
    const skills = await count(api.listRosterSkills({ season }), (rows) =>
      Math.max(...rows.map((p) => p.history.length)),
    );
    const careers = await count(
      api.listCareers(),
      (rows) => rows.filter((p) => p.seasons.length).length,
    );
    const grades = await count(api.listSchoolGrades());
    const recent = await count(api.listRosters({ season: season - 1 }));
    return { roster, skills, careers, grades, recent };
  });
  await check("quarter coverage", async () => {
    const g = snap.schedule.data.find(
      (g) => g.kind === "user_vs_user" && g.played && g.has_box_score,
    );
    const b = (await api.getGame(g.key, { season })).data.box_score;
    const q = b.Home.Quarters;
    return [
      typeof q,
      Array.isArray(q),
      Object.keys(q ?? {}).slice(0, 10),
      typeof q?.[0],
      b.Home.Score === q?.reduce?.((a, b) => a + b, 0),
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
