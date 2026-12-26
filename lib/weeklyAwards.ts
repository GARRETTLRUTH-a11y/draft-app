import {gameFlow,splits} from "./gameFlow";
import {findRuling} from "./rulings";
import { cpuAt } from "./autopilot";
import type { Game, GameSide } from "cfb27-dynasty";
import { teamKey, weekNumber, ReviewError } from "./dynasty";
import type { connectDynasty, snapshotFrom } from "./readDynasty";
import { type News, buildNews, winner, loser, scoreLine } from "./newsroom";
import { gameLeaders, topPlayers, type BoxLeaders } from "./playerAwards";
import type { SeasonData } from "./season";
import type { Center } from "./recruiting";

type Source = Awaited<ReturnType<typeof connectDynasty>>;
type Snapshot = Awaited<ReturnType<typeof snapshotFrom>>;
type Match = {
  game: Game;
  eligible: Map<number, string>;
  final: News["games"][number];
};
type Cache = <T>(key: string, fn: () => Promise<T>) => Promise<T>;
type Award = { title: string; name: string; detail: string };
export type Division = BoxLeaders & {
  games: number;
  covered: number;
  waiting: number;
  review: number;
  voided: number;
};
export type WeeklyAwards = {
  season: number;
  week: number;
  current: number;
  version: number;
  fresh: boolean;
  pvp: Division;
  cpu: Division;
  gameStars?: {away:number; home:number; flow?:string[]; stats?:ReturnType<typeof splits>; leaders?:string[]; lines:string[]}[];
  extras: Award[];
  syncedAt: News["syncedAt"];
};

export function recruitingLeader(center: Center, week: number): Award | null {
  // Events arrive newest first. Count a signing and a commitment only once.
  const seen = new Set<string>(),
    groups = new Map<string, { points: number; count: number; best: number }>();
  const events = center.news.filter(
    (e) => weekNumber(e.period, center.season) === week,
  );
  for (const e of events) {
    if (e.prospect == null) continue;
    const key = e.transfer + "/" + e.prospect;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!e.destination) continue;
    const group = groups.get(e.destination) ?? { points: 0, count: 0, best: 0 };
    group.points += e.stars;
    group.count++;
    group.best = Math.max(group.best, e.stars);
    groups.set(e.destination, group);
  }
  const list = [...groups].sort(
    (a, b) => b[1].points - a[1].points || b[1].best - a[1].best,
  );
  if (!list.length) return null;
  const best = list[0][1];
  const winners = list.filter(
    ([, g]) => g.points === best.points && g.best === best.best,
  );
  return {
    title: "Recruiter of the week",
    name: winners
      .map(([n]) => n)
      .sort()
      .join(" & "),
    detail:
      best.points +
      " total stars · " +
      best.best +
      "★ top addition" +
      (winners.length === 1
        ? " · " + best.count + (best.count === 1 ? " recruit" : " recruits")
        : " per school"),
  };
}

function teamAwards(
  matches: Match[],
  room: SeasonData,
  center: Center | null,
  week: number,
): Award[] {
  const awards: Award[] = [];
  const wins = matches
    .filter((m) => m.eligible.has(winner(m.final).key))
    .map((m) => m.final);
  const margin = (g: (typeof wins)[number]) => winner(g).score - loser(g).score;
  const best = [...wins].sort(
    (a, b) => margin(b) - margin(a) || winner(b).score - winner(a).score,
  )[0];
  if (best)
    awards.push({
      title: "Most dominant win",
      name: winner(best).name,
      detail: scoreLine(best) + " · +" + margin(best),
    });
  const upset = wins
    .filter((g) => g.upset)
    .sort(
      (a, b) => loser(a).poll! - loser(b).poll! || margin(b) - margin(a),
    )[0];
  if (upset)
    awards.push({
      title: "Biggest upset",
      name: winner(upset).name,
      detail: scoreLine(upset),
    });
  const duel = wins
    .filter((g) => g.pvp)
    .sort(
      (a, b) => margin(a) - margin(b) || winner(b).score - winner(a).score,
    )[0];
  if (duel)
    awards.push({
      title: "Closest PvP",
      name: winner(duel).name,
      detail: scoreLine(duel),
    });
  const beats = matches
    .flatMap(({ game, final }) => {
      if (!final.pvp) return [];
      const rows = (room.genesisPicks?.matchups || []).filter(
        (m) =>
          m.seasonYear === game.season &&
          m.status === "settled" &&
          (m.seasonWeek != null
            ? m.seasonWeek === week + 1
            : weekNumber(m.stage || "", game.season) === week) &&
          [final.away, final.home].every((t) =>
            [teamKey(m.awayTeam), teamKey(m.homeTeam)].includes(
              teamKey(t.name),
            ),
          ),
      );
      if (rows.length !== 1) return [];
      const m = rows[0];
      const [a, b] =
        teamKey(m.awayTeam) === teamKey(final.away.name)
          ? [final.away, final.home]
          : [final.home, final.away];
      if (
        !Number.isFinite(m.awayLine) ||
        m.finalAwayScore !== a.score ||
        m.finalHomeScore !== b.score
      )
        return [];
      const result = a.score - b.score + m.awayLine;
      if (!result) return [];
      const lost = result < 0 ? a : b,
        line = result < 0 ? m.awayLine : -m.awayLine;
      return [
        {
          distance: Math.abs(result),
          side: lost.name + " " + (line > 0 ? "+" : "") + line,
          final,
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance);
  if (beats.length)
    awards.push({
      title: "Bad beat",
      name: beats[0].side,
      detail:
        "Missed the spread by " +
        beats[0].distance +
        " · " +
        scoreLine(beats[0].final),
    });
  if (center) {
    const leader = recruitingLeader(center, week);
    if (leader) awards.push(leader);
  }
  return awards;
}

function division(): Division {
  return {
    games: 0,
    covered: 0,
    waiting: 0,
    review: 0,
    voided: 0,
    offense: [],
    defense: [],
  };
}
export async function readWeeklyAwards(
  source: Source,
  snap: Snapshot,
  room: SeasonData,
  league: number,
  center: Center | null,
  requested?: number,
  cache: Cache = async (_key, fn) => fn(),
  now = Date.now(),
): Promise<WeeklyAwards> {
  const news = buildNews(room, snap, league, now);
  const { season, version, fresh, syncedAt } = news;
  const week = requested ?? Math.max(0, news.week - 1);
  if (!Number.isInteger(week) || week < 0 || week > news.week)
    throw new ReviewError(
      "Choose a week in this season through Week " + news.week + ".",
    );
  const pvp = division(),
    cpu = division(),
    games: Match[] = [];
  const seen = new Set<string>();
  for (const g of snap.schedule.data) {
    if (
      g.season !== season ||
      weekNumber(g.displayed_week, season) !== week ||
      !["user_vs_user", "user_vs_cpu"].includes(g.kind)
    )
      continue;
    const group =
      g.kind === "user_vs_user" &&
      ![g.home, g.away].some((s) => cpuAt(room, s.team, week + 1))
        ? pvp
        : cpu;
    const ruling=findRuling(room,season,week,g.away.team,g.home.team);
    if(ruling?.ruling?.kind==="accept"){group.voided++;continue;}
    const eligible = new Map<number, string>();
    const human = (s: GameSide) =>
      !cpuAt(room, s.team, week + 1) &&
      s.user_id >= 0 &&
      s.user_name?.toLowerCase() !== "pc-sync-01";
    for (const side of [g.away, g.home]) {
      if (!human(side)) continue;
      const school = news.rankings.find(
        (r) => teamKey(r.name) === teamKey(side.team),
      );
      if (
        school &&
        snap.members.data.some(
          (m) =>
            m.user_id === side.user_id &&
            m.team_key === side.team_key &&
            teamKey(m.team_name) === teamKey(school.name) &&
            m.user_name.toLowerCase() !== "pc-sync-01",
        )
      )
        eligible.set(side.team_key, school.name);
    }
    if (!eligible.size) continue;
    const id = g.away.team_key + "/" + g.home.team_key;
    if (seen.has(id)) continue;
    seen.add(id);
    if (
      news.voided.some(
        (e) =>
          e.week === week &&
          teamKey(e.away) === teamKey(g.away.team) &&
          teamKey(e.home) === teamKey(g.home.team),
      )
    ) {
      group.voided++;
      continue;
    }
    if (
      eligible.size !== (group === pvp ? 2 : 1) ||
      (group === cpu && [g.home, g.away].filter(human).length !== 1)
    ) {
      group.review++;
      continue;
    }
    if (!g.played) {
      group.waiting++;
      continue;
    }
    const final = news.games.find(
      (f) =>
        f.week === week &&
        f.pvp === (group === pvp) &&
        f.away.key === g.away.team_key &&
        f.home.key === g.home.team_key &&
        f.away.score === g.away.score &&
        f.home.score === g.home.score,
    );
    if (!final) {
      group.review++;
      continue;
    }
    games.push({ game: g, eligible, final });
    group.games++;
  }
  const gameStars: NonNullable<WeeklyAwards["gameStars"]> = [];
  // Bound parallelism and never persist raw box scores or CPU-only performances.
  for (let i = 0; i < games.length; i += 4)
    await Promise.all(
      games.slice(i, i + 4).map(async ({ game, eligible, final }) => {
        const group = final.pvp ? pvp : cpu;
        if (!game.has_box_score) return;
        const key = [
          "genesis-box-v4",
          league,
          season,
          week,
          game.key,
          game.updated_at,
          game.away.score,
          game.home.score,
          ...eligible.keys(),
        ].join("/");
        const box = await cache(key, async () => {
          const res=await source.api.getGame(game.key,{season});
          const value = gameLeaders(
            game,
            res,
            league,
            version,
            eligible,
          );
          if (!value) throw Error("Pending game details");
          return {...value,stats:splits(res.data.box_score!,final.away,final.home),flow:gameFlow(res.data.box_score!,final.away,final.home)};
        }).catch(() => null);
        if (!box) return;
        gameStars.push({
          away: final.away.key,
          home: final.home.key,
          flow:box.flow, stats:box.stats, leaders:box.leaders,
          lines: [...box.offense, ...box.defense].map(
            p=>p.name+" ("+p.school+") · "+p.line,
          ),
        });
        group.covered++;
        group.offense.push(...box.offense);
        group.defense.push(...box.defense);
      }),
    );
  for (const d of [pvp, cpu]) {
    d.offense = topPlayers(d.offense);
    d.defense = topPlayers(d.defense);
  }
  const recruits =
    center?.fresh && center.season === season && center.version === version
      ? center
      : null;
  return {
    season,
    week,
    current: news.week,
    version,
    syncedAt,
    fresh,
    pvp,
    cpu,
    gameStars: gameStars.sort((a,b)=>a.away-b.away || a.home-b.home),
    extras: teamAwards(games, room, recruits, week),
  };
}
