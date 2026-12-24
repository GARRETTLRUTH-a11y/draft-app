import {weeklyTiers} from "./weeklyTiers";
import {recruitingReport as weeklyRecruitingReport} from "./weeklyRecruiting";
import { sportsCenterEdition } from "./sportsCenterCard";
import type { connectDynasty, snapshotFrom } from "./readDynasty";
import type { TeamDashboard } from "./teamDashboard";
import type { Center } from "./recruiting";
import { playerMetrics } from "./leagueStats";
import { teamKey, weekNumber } from "./dynasty";
import { careers, type LegacyFeed } from "./legacy";
import { scoreLine, winner, loser, type News } from "./newsroom";
import type { WeeklyAwards } from "./weeklyAwards";
type Source = Awaited<ReturnType<typeof connectDynasty>>;
type Snapshot = Awaited<ReturnType<typeof snapshotFrom>>;
type Numbers = Record<string, number>;
const metrics = (s: Numbers) =>
  Object.fromEntries(
    Object.keys(playerMetrics)
      .filter((k) => Number.isFinite(s?.[k]) && s[k] !== 0)
      .map((k) => [k, s[k]]),
  );
export function impact(s: Numbers) {
  const n = (k: string) => s[k] || 0;
  return (
    Math.round(
      10 *
        (n("passYards") / 25 +
          4 * n("passTD") +
          (n("rushYards") + n("receivingYards")) / 10 +
          6 * (n("rushTD") + n("receiveTouchdowns")) +
          0.5 * n("receiveReceptions") +
          n("defenseTotalTackles") +
          n("defenseTacklesForLoss") +
          3 * n("defenseSacks") +
          5 * n("defenseInterceptions") +
          3 * n("defenseFumbleForced") +
          n("blockPancakes") +
          3 * n("kickFieldGoalsMade") +
          (n("kickReturnYards") + n("puntReturnYards")) / 25),
    ) / 10
  );
}
export function recruitingReport(center: Center) {
  const incoming = center.rows.filter(
    (p) => p.committed && p.school && center.schools.includes(p.school),
  );
  const summary = center.schools.map((name) => {
    const group = incoming.filter((p) => p.school === name);
    const portal = group.filter((p) => p.transfer),
      lost = center.rows.filter(
        (p) =>
          p.transfer &&
          teamKey(p.origin) === teamKey(name) &&
          p.committed &&
          p.school &&
          p.school !== name,
      );
    const rank = center.ranks.find((r) => r.name === name);
    const best = [...group].sort(
      (a, b) => b.stars - a.stars || a.rank - b.rank,
    )[0];
    return {
      name,
      rank: rank?.rank,
      points: rank?.points,
      nil: rank?.nil,
      commits: group.length,
      signed: group.filter((p) => p.signed).length,
      blue: group.filter((p) => p.stars >= 4).length,
      best: best ? best.stars + "★ " + best.pos + " " + best.name : null,
      added: portal.length,
      lost: lost.length,
      net:
        portal.reduce((a, b) => a + b.stars, 0) -
        lost.reduce((a, b) => a + b.stars, 0),
    };
  });
  return {
    summary,
    portal: summary.some((s) => s.added || s.lost),
    signings: incoming
      .filter((p) => p.signed)
      .sort((a, b) => b.stars - a.stars || a.rank - b.rank)
      .map((p) => ({
        school: p.school,
        name: p.name,
        pos: p.pos,
        stars: p.stars,
        rank: p.rank,
      })),
  };
}
export function recruitEdition(c: Center, week: number, news: News) {
  const {commits:moves, table, movers, pending} = weeklyRecruitingReport(news,c,week);
  const steals = moves
    .filter((e) => e.destination && (e.kind === "Flip" || e.stars >= 4))
    .sort(
      (a, b) =>
        Number(b.kind === "Flip") - Number(a.kind === "Flip") ||
        b.stars - a.stars ||
        (a.nationalRank || 9999) - (b.nationalRank || 9999),
    );
  const steal = steals[0];
  const battles = c.rows
    .filter((p) => p.battle && p.stars >= 4)
    .sort((a, b) => b.stars - a.stars || a.rank - b.rank)
    .map(({ name, stars, pos, rank, targets, stage }) => ({
      name,
      stars,
      pos,
      rank,
      targets,
      stage,
    }));
  return {
    classes: table, movers, pending,
    moves: moves.map(({ headline, stars, kind, position, nationalRank }) => ({
      nationalRank,
      headline,
      stars,
      kind,
      position,
    })),
    steal: steal ? steal.stars + "★ " + steal.headline : null,
    battles: weekNumber(c.boardWeek, c.season) === week ? battles : [],
  };
}
export async function readPrograms(
  source: Source,
  snap: Snapshot,
  teams: TeamDashboard,
  center: Center | null,
) {
  const { api, league } = source,
    { season } = teams,
    period = league.data.current_period!;
  const valid = (x: { league_id: number; data_version: number }) =>
    x.league_id === league.league_id && x.data_version === league.data_version;
  const [rosters, skills, history, grades, teamStats, stats, cal] =
    await Promise.all([
      api.listRosters({ season }, { timeoutMs: 18000 }),
      api.listRosterSkills({ season }, { timeoutMs: 20000 }).catch(() => null),
      api.listCareers().catch(() => null),
      api.listSchoolGrades().catch(() => null),
      api.listTeamStats({ period: "current" }).catch(() => null),
      api.listPlayerStats({ period: "current" }).catch(() => null),
      source.calendar(true),
    ]);
  if (!valid(rosters) || rosters.season !== season)
    throw Error("Roster changed");
  const skillMap = new Map(
    (skills && valid(skills) && skills.season === season
      ? skills.data
      : []
    ).map((p) => [p.player_key, p]),
  );
  const careerMap = new Map(
    (history && valid(history) ? history.data : []).map((p) => [
      p.player_key,
      p,
    ]),
  );
  const numbers = new Map(
    (stats && valid(stats) && stats.period.id === period.id
      ? stats.data
      : []
    ).map((p) => [p.player_key, p]),
  );
  const schools = teams.teams.map((t) => {
    const id = snap.standings!.data.find(
      (s) => teamKey(s.name) === teamKey(t.name),
    )!.team_key;
    const gradesList =
      grades && valid(grades) && grades.period.season === season
        ? grades.data.flatMap((g) => {
            const row = g.rows.find((r) => r.team_key === id);
            return row
              ? [{ name: g.grade, letter: row.letter, rank: row.rank }]
              : [];
          })
        : [];
    const spend =
      teamStats && valid(teamStats) && teamStats.period.id === period.id
        ? teamStats.data.find((s) => s.team_key === id)?.nil_spend
        : null;
    const nil =
      spend && typeof spend === "object" && Number.isFinite(spend.total)
        ? (Object.fromEntries(
            Object.entries(spend).filter(
              ([k, v]) =>
                [
                  "qb",
                  "rb",
                  "wr",
                  "te",
                  "ol",
                  "dl",
                  "lb",
                  "db",
                  "kp",
                  "total",
                ].includes(k) && Number.isFinite(v),
            ),
          ) as Record<string, number>)
        : null;
    const players = rosters.data
      .filter((p) => p.team_key === id)
      .map((p) => {
        const h = skillMap.get(p.player_key),
          c = careerMap.get(p.player_key),
          r = numbers.get(p.player_key);
        const track =
          h && h.team_key === id && Array.isArray(h.history)
            ? h.history
                .filter((s) => Number.isFinite(s.overall))
                .map((s) => ({
                  label: cal.label(s.season_text),
                  overall: s.overall,
                }))
            : [];
        const previous =
          c && c.first_name === p.first_name && c.last_name === p.last_name
            ? c.seasons
                .filter((s) => s.season < season)
                .map((s) => ({
                  year: s.season,
                  school: s.school,
                  games: s.games_played,
                  stats: metrics(s.stats),
                }))
            : [];
        const row = r?.team_key === id ? metrics(r.stats) : {};
        return {
          id: p.player_key,
          name: p.name || p.first_name + " " + p.last_name,
          school: t.name,
          pos: p.position,
          year: p.class_year,
          number: p.jersey,
          redshirt: p.redshirt === "CU",
          archetype: p.archetype,
          overall: p.overall,
          height: p.height,
          weight: p.weight,
          hometown: p.hometown,
          track,
          gain:
            track.length >= 2
              ? track[track.length - 1].overall - track[0].overall
              : null,
          stats: row,
          impact: impact(row),
          previous,
        };
      })
      .sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name));
    const gains = players.flatMap((p) => (p.gain == null ? [] : [p.gain]));
    const production = [
      "passYards",
      "rushYards",
      "receivingYards",
      "defenseTotalTackles",
    ].map((key) => {
      let total = 0,
        senior = 0;
      for (const p of players) {
        total += p.stats[key] || 0;
        if (p.year === "SR") senior += p.stats[key] || 0;
      }
      return {
        key,
        total,
        senior,
        remaining:
          total > 0 ? Math.round((100 * (total - senior)) / total) : null,
      };
    });
    return {
      name: t.name,
      cpu: t.cpu,
      players,
      grades: gradesList,
      nil,
      production,
      tracked: gains.length,
      growth: gains.length
        ? Math.round((100 * gains.reduce((a, b) => a + b, 0)) / gains.length) /
          100
        : null,
    };
  });
  return {
    schools,
    season,
    version: teams.version,
    week: teams.label,
    syncedAt: teams.syncedAt,
    classes:
      center?.version === teams.version ? recruitingReport(center) : null,
  };
}
export type Programs = Awaited<ReturnType<typeof readPrograms>>;
export type Athlete = Programs["schools"][number]["players"][number];
export function coachProfiles(
  legacy: LegacyFeed,
  center: Center | null,
  news: News | null,
) {
  return careers(legacy).map((c) => {
    const wins = c.games
      .filter(
        (g) =>
          g.pvp && (g.a.score > g.b.score ? g.a.coach : g.b.coach) === c.name,
      )
      .sort(
        (a, b) =>
          Math.abs(b.a.score - b.b.score) - Math.abs(a.a.score - a.b.score),
      );
    const signature = wins[0],
      rank = center?.ranks.find((r) => r.name === c.current);
    const upsets =
      news?.upsets
        .filter(
          (g) =>
            (g.away.score > g.home.score ? g.away.name : g.home.name) ===
            c.current,
        )
        .map((g) => scoreLine(g)) ?? [];
    return {
      name: c.name,
      current: c.current,
      teams: c.teams,
      wins: c.wins,
      losses: c.losses,
      pvpWins: c.pvpWins,
      pvpLosses: c.pvpLosses,
      best: c.best,
      rank: c.rank,
      points: c.points,
      signature: signature
        ? signature.year +
          " · " +
          signature.a.team +
          " " +
          signature.a.score +
          "–" +
          signature.b.score +
          " " +
          signature.b.team
        : null,
      upsets,
      titles: c.honors.map(
        (t) =>
          t.year +
          " · " +
          (t.national ? "National championship" : t.conference) +
          " · " +
          t.winner,
      ),
      seasons: c.seasons.map(({ year, teams, wins, losses }) => ({
        year,
        teams,
        wins,
        losses,
      })),
      recruits: rank
        ? {
            rank: rank.rank,
            commits: rank.commits,
            blue: rank.four + rank.five,
          }
        : null,
    };
  });
}
export type Profiles = ReturnType<typeof coachProfiles>;
export function issue(n: News, c: Center | null, a: WeeklyAwards) {
  const edition = sportsCenterEdition(n, a, c, a.week);
  const games = n.games.filter((g) => g.week === a.week);
  const results = games.map((g) => ({
    pvp: g.pvp,
    line: scoreLine(g),
    first: winner(g),
    second: loser(g),
    upset: g.upset,
  }));
  const headline =
    games.find((g) => g.upset && g.pvp) ??
    games.find((g) => g.upset) ??
    games
      .filter((g) => g.pvp)
      .sort(
        (x, y) =>
          Math.abs(x.away.score - x.home.score) -
          Math.abs(y.away.score - y.home.score),
      )[0] ??
    games[0];
  const lead = headline ? scoreLine(headline) : "The week ahead";
  const story = headline
    ? (headline.upset
        ? "Upset · "
        : headline.pvp
          ? "Head to head · "
          : "Final · ") +
      Math.abs(headline.away.score - headline.home.score) +
      " points separated the teams. "
    : "";
  return {
    week: a.week,
    current: n.week,
    season: n.season,
    lead,
    story:
      story +
      games.length +
      " confirmed finals, including " +
      games.filter((g) => g.pvp).length +
      " PvP games and " +
      games.filter((g) => g.upset).length +
      " ranked upsets.",
    results,
    disconnects:games.filter(g=>g.disconnect).map(g=>scoreLine(g)),
    extras: a.extras,
    players: [
      ["PvP", a.pvp],
      ["vs CPU", a.cpu],
    ].flatMap(([kind, g]) =>
      typeof g === "string"
        ? []
        : [
            ...g.offense.map((p) => ({ kind: kind + " offense", ...p })),
            ...g.defense.map((p) => ({ kind: kind + " defense", ...p })),
          ],
    ),
    tiers: a.week===n.week-1?weeklyTiers(n):[],
    discordPreview: edition?.card ?? null,
    features: edition?.stories ?? null,
    provisional:
      !a.fresh ||
      a.week === a.current ||
      [a.pvp, a.cpu].some(
        (t) => t.review || t.waiting || t.games !== t.covered,
      ),
    recruiting: c?.fresh && c.season===n.season && c.version === n.version ? recruitEdition(c, a.week,n) : null,
    rankings:
      a.week === n.week && !n.mismatches
        ? n.rankings
            .slice(0, 5)
            .map((t) => ({ name: t.name, rank: t.rank, change: t.change }))
        : [],
  };
}
export type Issue = ReturnType<typeof issue>;
