import { historySource } from "./historySource";
import { leagueHistory } from "./leagueHistory";
import { tickets, ticketResult } from "./pickLedger";
import { lineWeek } from "./modelReport";
import { cpuMatch } from "./autopilot";
import type { SeasonData } from "./season";
import type { connectDynasty } from "./readDynasty";
import type { Snapshot } from "./leagueOps";

export async function seasonArchive(
  room: SeasonData,
  source: Awaited<ReturnType<typeof connectDynasty>>,
  snap: Snapshot,
  league: number,
) {
  const year = room.seasonYear;
  const [history, classes] = await Promise.all([
    historySource(source, snap.schedule, snap.standings),
    source.api.listRecruitingClasses({ type: "overall" }),
  ]);
  if (
    !snap.standings ||
    classes.league_id !== league ||
    classes.data_version !== snap.league.data_version ||
    year !== classes.period.season ||
    !classes.data.length
  )
    throw Error();
  const data = leagueHistory(room, snap, history, league);
  if (!data.apiYears.includes(year)) throw Error();
  const betting = (room.genesisPicks?.matchups || [])
    .filter((g) => g.seasonYear === year && !g.cpuOnly && !cpuMatch(room, g))
    .map((g) => ({
      week: lineWeek(g),
      away: g.awayTeam,
      home: g.homeTeam,
      line: g.displayLine,
      status: g.status,
      score: [g.finalAwayScore, g.finalHomeScore],
      picks: tickets(g).map((t) => ({
        coach: t.discordUsername,
        team: t.team,
        price: t.price,
        ...ticketResult(g, t),
      })),
    }));
  const current = (r: { year: number }) => r.year === year;
  const records = data.games.filter(current),
    titles = data.titles.filter(current),
    awards = data.awards.filter(current),
    rulings = data.rulings.filter(current),
    changes = room.coachEvents?.filter(current) || [];
  const notes: string[] = [];
  if (!data.honorsAvailable) notes.push("Award feed unavailable");
  if (!awards.length) notes.push("No season awards recorded yet");
  if (!titles.length) notes.push("No titles recorded yet");
  if (betting.some((g) => ["open", "locked"].includes(g.status)))
    notes.push("Unsettled lines");
  if (data.skipped) notes.push("League history has excluded rows");
  return {
    year,
    stage: room.currentWeek,
    at: new Date().toISOString(),
    label: snap.league.data.season_text,
    dataVersion: snap.league.data_version,
    notes,
    records,
    standings: snap.standings.data,
    titles,
    awards,
    rulings,
    betting,
    recruiting: classes.data,
    changes,
    coaches: room.players.map(({ team, name }) => ({ team, name })),
  };
}
