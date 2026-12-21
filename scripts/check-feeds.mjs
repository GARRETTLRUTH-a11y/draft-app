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
  const api = source.api;
  const check = async (name, fn) => {
    try {
      console.log("Genesis member " + name,JSON.stringify(await fn()));
    } catch (e) { console.log("Genesis member " + name + " unavailable", e.status ?? e.name); }
  };
  await check("rankings",()=>buildNews(room,snap,league).rankings.length);
  await check("recruiting",async()=>{
    const d=buildCenter(await recruitingFrom(source),room,league);
    return [d.rows.length,d.ranks.length,d.news.length,d.boardWeek,d.classWeek,d.week];
  });
  for (const method of ["listTeamStats","listPlayerStats","listHeismanWatch"]) {
    await check(method,async()=>{
      const d=await api[method]({period:"current"});
      return [d.data.length,d.period?.id===source.league.data.current_period.id,[...new Set(d.data.flatMap(r=>Object.keys(r.stats||{})))].filter(k=>/^[a-z0-9_]+$/i.test(k)).slice(0,100)];
    });
  }
  await check("history",async()=>{
    const h=leagueHistory(room,snap,await historySource(source,snap.schedule,snap.standings),league);
    return [h.apiYears,h.games.length,h.titles.length,h.awards.length];
  });
}
