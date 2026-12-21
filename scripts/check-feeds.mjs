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
      d.boardWeek,
      d.classWeek,
      d.week,
    ];
  });
  await check("game coverage", async () => {
    const games = snap.schedule.data.filter(
      (g) => g.played && g.kind !== "cpu_vs_cpu",
    );
    const types = {};
    for (const g of games) {
      const tag = [g.displayed_week, g.kind, g.has_box_score].join("/");
      types[tag] = (types[tag] || 0) + 1;
    }
    const g =
      games.find((g) => g.has_box_score && g.kind === "user_vs_user") ||
      games.find((g) => g.has_box_score);
    if (g) {
      const res = await source.api.getGame(g.key, { season: g.season });
      // The provider's box score has an untyped schema. Only log field names and array sizes.
      const paths = [];
      function schema(x, path, depth) {
        if (!x || typeof x !== "object" || depth > 5 || paths.length >= 32)
          return;
        if (Array.isArray(x))
          return schema(x[0], path + "[" + x.length + "]", depth + 1);
        const keys = Object.keys(x).filter((k) =>
          /^[a-zA-Z_][a-zA-Z0-9_]{0,45}$/.test(k),
        );
        if (!keys.length) return;
        paths.push([path, keys.slice(0, 155).join(",")]);
        for (const key of keys) schema(x[key], path + "." + key, depth + 1);
      }
      schema(res.data?.box_score, "game", 0);
      for (const [path, keys] of paths)
        console.log("Genesis member fields", path, keys);
    }
    return types;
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
