import type { Game, GameResponse } from "cfb27-dynasty";
import type { SeasonData, GenesisPickMatchup as Match } from "./season";
import { weekNumber, teamKey, ReviewError } from "./dynasty";
import { leaders, type LeagueStats } from "./leagueStats";
import { buildTeams, type TeamDashboard } from "./teamDashboard";
import { gameLeaders } from "./playerAwards";
import { leagueOrigin } from "./leagueShare";
import type { snapshotFrom, connectDynasty } from "./readDynasty";
import { buildNews } from "./newsroom";
import { buildBook } from "./bookSnapshot";

type Snap = Awaited<ReturnType<typeof snapshotFrom>>;
type Source = Awaited<ReturnType<typeof connectDynasty>>;
const tidy = (s: string) =>
  s
    .replace(/[^\p{L}\p{N} .’&'-]/gu, " ")
    .trim()
    .slice(0, 55);
export function scout(
  board: TeamDashboard,
  name: string,
  stats?: LeagueStats | null,
) {
  const t = board.teams.find((t) => t.name === name);
  if (!t) return null;
  const values = stats?.teams.find((r) => r.school === name)?.stats ?? {};
  const stars = [
    ["passYards", "pass yds"],
    ["rushYards", "rush yds"],
    ["receivingYards", "rec yds"],
    ["defenseSacks", "sacks"],
    ["defenseInterceptions", "INT"],
  ].flatMap(([metric, label]) => {
    const p = leaders(stats?.players ?? [], metric, name)[0];
    return p
      ? [
          {
            name: tidy(p.name),
            position: p.position,
            value: p.stats[metric],
            label,
          },
        ]
      : [];
  });
  const pass = values.OffPassYardsPerGame,
    run = values.OffRushYardsPerGame;
  const share = pass + run > 0 ? Math.round((100 * pass) / (pass + run)) : null;
  const form = t.games
    .filter((g) => g.score)
    .slice(-3)
    .reverse()
    .map(
      (g) =>
        (g.score!.won ? "W " : "L ") +
        g.score!.us +
        "–" +
        g.score!.them +
        " vs " +
        g.opponent,
    );
  const place = (metric: string) => {
    const list = leaders(stats?.teams ?? [], metric);
    const i = list.findIndex((r) => r.school === name);
    return i < 0
      ? null
      : list.findIndex((r) => r.stats[metric] === list[i].stats[metric]) + 1;
  };
  return {
    name,
    record: t.record,
    rank: t.rank,
    overall: t.overall,
    offense: t.offense,
    defense: t.defense,
    values,
    stars,
    share,
    form,
    pointsRank: place("OffPointsPerGame"),
    defenseRank: place("DefPointsPerGame"),
  };
}
type Scout = NonNullable<ReturnType<typeof scout>>;
export function forecast(a: Scout, h: Scout, spread: number, total: number): Forecast {
  const mean = (x: number, y: number) =>
    Number.isFinite(x) && Number.isFinite(y) ? (x + y) / 2 : total / 2;
  const away = mean(a.values.OffPointsPerGame, h.values.DefPointsPerGame),
    home = mean(h.values.OffPointsPerGame, a.values.DefPointsPerGame);
  const margin = Math.max(
    -40,
    Math.min(40, -spread * 0.7 + (away - home) * 0.3),
  );
  const points = total * 0.65 + (away + home) * 0.35;
  const x = Math.max(3, Math.round((points + margin) / 2)),
    y = Math.max(3, Math.round((points - margin) / 2));
  return {
    away: x,
    home: y,
    awayChance: Math.round(100 / (1 + Math.exp(-margin / 11))),
    total,
  };
}
export type Forecast = { away: number; home: number; awayChance: number; total: number };
// Only count meetings with a known year and stage, before this fixture.
// A duplicate import or conflicting report must not add another win.
export function recordedSeries(
  room: SeasonData,
  away: string,
  home: string,
  week: number,
) {
  const a = teamKey(away),
    h = teamKey(home);
  const wins = new Map<string, string>();
  for (const g of room.genesisHistory?.games ?? []) {
    if (
      g.gameType !== "pvp" ||
      !g.seasonYear ||
      g.seasonYear > room.seasonYear ||
      !g.stage ||
      ![g.scoreA, g.scoreB].every((s) => Number.isInteger(s) && s >= 0) ||
      g.scoreA === g.scoreB
    )
      continue;
    const x = teamKey(g.teamA),
      y = teamKey(g.teamB);
    if (!((x === a && y === h) || (x === h && y === a))) continue;
    const n = weekNumber(g.stage, g.seasonYear);
    if (g.seasonYear === room.seasonYear && (n == null || n >= week)) continue;
    const id = g.seasonYear + "/" + (n ?? g.stage.toLowerCase().trim());
    const winner = g.scoreA > g.scoreB ? x : y;
    wins.set(id, wins.has(id) && wins.get(id) !== winner ? "" : winner);
  }
  const list = [...wins.values()].filter(Boolean);
  const first = list.filter((k) => k === a).length;
  return list.length
    ? "Recorded PvP series · " +
        tidy(away) +
        " " +
        first +
        "–" +
        (list.length - first) +
        " " +
        tidy(home)
    : null;
}
export function preview(
  board: TeamDashboard,
  stats: LeagueStats | null | undefined,
  away: string,
  home: string,
  spread: number,
  total: number,
) {
  const a = scout(board, away, stats),
    h = scout(board, home, stats);
  if (!a || !h) return null;
  const prediction = forecast(a, h, spread, total);
  const set = (t: Scout) =>
    tidy(t.name) +
    " (" +
    t.record +
    ") · " +
    t.overall +
    " OVR" +
    (Number.isFinite(t.values.OffPointsPerGame)
      ? " · " + t.values.OffPointsPerGame.toFixed(1) + " PPG"
      : "") +
    (Number.isFinite(t.values.DefPointsPerGame)
      ? " · " + t.values.DefPointsPerGame.toFixed(1) + " allowed"
      : "") +
    (t.share !== null ? " · " + t.share + "% pass yards" : "");
  const [attack, defend] =
    a.offense - h.defense >= h.offense - a.defense ? [a, h] : [h, a];
  const angle =
    attack.name +
    " offense (" +
    attack.offense +
    ") vs " +
    defend.name +
    " defense (" +
    defend.defense +
    ")";
  const stars = [a, h].flatMap((t) =>
    t.stars[0]
      ? [t.stars[0].name + " · " + t.stars[0].value + " " + t.stars[0].label]
      : [],
  );
  const text = [
    "**GENESIS GAME PREVIEW**",
    set(a),
    set(h),
    "Key matchup · " + angle,
    stars.length ? "Watch · " + stars.join(" / ") : "",
    "Projection · " +
      a.name +
      " " +
      prediction.away +
      "–" +
      prediction.home +
      " " +
      h.name +
      " · " +
      a.name +
      " " +
      prediction.awayChance +
      "% · Model total " +
      total,
    "[Full scouting report](<" +
      leagueOrigin +
      "/gameday?week=" +
      board.week +
      "&school=" +
      encodeURIComponent(away) +
      ">)",
  ]
    .filter(Boolean)
    .join("\n");
  return { prediction, angle, text };
}
function quarters(value: unknown, score: number) {
  if (
    !Array.isArray(value) ||
    value.length < 4 ||
    value.length > 20 ||
    !value.every((n) => Number.isInteger(n) && n >= 0) ||
    value.reduce((a, b) => a + b, 0) !== score
  )
    return null;
  return value as number[];
}
export function recap(
  game: Game,
  res: GameResponse,
  league: number,
  version: number,
  names: Map<number, string>,
  f?: Forecast,
) {
  const leaders = gameLeaders(game, res, league, version, names);
  if (!leaders) return null;
  const b = res.data.box_score!;
  const sides = (
    [
      ["Away", game.away],
      ["Home", game.home],
    ] as const
  ).map(([side, g]) => {
    const raw = b[side] as {
      Quarters?: unknown;
      Stats?: Record<string, number>;
    };
    const v = raw.Stats || {};
    return {
      team: names.get(g.team_key) ?? g.team,
      score: g.score,
      q: quarters(raw.Quarters, g.score),
      turnovers: v.turnovers,
      yards: v.offYardsGained,
    };
  });
  const [a, h] = sides;
  const [w, l] = a.score > h.score ? [a, h] : [h, a];
  const margin = w.score - l.score;
  const half = (q: number[]) => q[0] + q[1];
  const deficit = w.q && l.q ? half(l.q) - half(w.q) : 0;
  const headline =
    w.team +
    (deficit > 0
      ? " erased a " + deficit + "-point halftime deficit to beat "
      : margin <= 7
        ? " edged "
        : " beat ") +
    l.team +
    " " +
    w.score +
    "–" +
    l.score +
    ".";
  const periods =
    a.q && h.q && a.q.length === h.q.length
      ? a.q
          .slice(
            0,
            a.q.length === 5 && a.q[4] === 0 && h.q[4] === 0 ? 4 : a.q.length,
          )
          .map(
            (v, i) =>
              (i < 4 ? "Q" + (i + 1) : "OT" + (i - 3)) +
              " " +
              v +
              "–" +
              h.q![i],
          )
          .join(" · ")
      : "";
  const turnovers =
    Number.isFinite(a.turnovers) && Number.isFinite(h.turnovers)
      ? "Turnovers · " +
        a.team +
        " " +
        a.turnovers +
        ", " +
        h.team +
        " " +
        h.turnovers
      : "";
  const stars = [leaders.offense[0], leaders.defense[0]].flatMap((p, i) =>
    p
      ? [
          (i ? "Defense" : "Offense") +
            " · " +
            tidy(p.name) +
            " (" +
            p.school +
            ") · " +
            p.line,
        ]
      : [],
  );
  const forecast = f
    ? "Projected " +
      f.away +
      "–" +
      f.home +
      " · " +
      (f.away === f.home
        ? "projected tie"
        : f.away > f.home === a.score > h.score
          ? "winner correct"
          : "winner missed") +
      " · margin off by " +
      Math.abs(a.score - h.score - (f.away - f.home))
    : "";
  return {
    headline,
    periods,
    turnovers,
    stars,
    forecast,
    sides,
    text: [headline, periods, turnovers, ...stars, forecast]
      .filter(Boolean)
      .join("\n"),
  };
}
function matches(m: Match, g: Game, week: number) {
  return (
    m.seasonYear === g.season &&
    (m.seasonWeek == null
      ? weekNumber(m.stage || "", g.season) === week
      : m.seasonWeek === week + 1) &&
    [m.awayTeam, m.homeTeam].map(teamKey).sort().join("/") ===
      [g.away.team, g.home.team].map(teamKey).sort().join("/")
  );
}
export async function finalRecap(m: Match, room: SeasonData) {
  if(m.ruling?.kind==="accept")return "";
  const league = Number(process.env.GENESIS_LEAGUE_ID),
    key = process.env.DYNASTY_API_KEY;
  if (
    !key ||
    !league ||
    m.status !== "settled" ||
    m.seasonYear !== room.seasonYear
  )
    return "";
  const { connectDynasty, snapshotFrom } = await import("./readDynasty");
  const source = await connectDynasty(league, key.trim()),
    snap = await snapshotFrom(source, true);
  const week =
    m.seasonWeek != null
      ? m.seasonWeek - 1
      : weekNumber(m.stage || "", m.seasonYear);
  if (week === null) return "";
  const games = snap.schedule.data.filter(
    (g) =>
      g.played &&
      g.kind === "user_vs_user" &&
      weekNumber(g.displayed_week, g.season) === week &&
      matches(m, g, week),
  );
  if (games.length !== 1) return "";
  const g = games[0],
    swap = teamKey(g.away.team) !== teamKey(m.awayTeam);
  if (
    !g.has_box_score ||
    g.away.score !== (swap ? m.finalHomeScore : m.finalAwayScore) ||
    g.home.score !== (swap ? m.finalAwayScore : m.finalHomeScore)
  )
    return "";
  const names = new Map([
    [g.away.team_key, g.away.team],
    [g.home.team_key, g.home.team],
  ]);
  const result = recap(
    g,
    await source.api.getGame(g.key, { season: g.season }),
    league,
    snap.league.data_version,
    names,
    swap ? undefined : m.forecast,
  );
  return result?.text.slice(0, 850) ?? "";
}
export async function gameDay(
  source: Source,
  snap: Snap,
  room: SeasonData,
  league: number,
  stats: LeagueStats | null,
  requested?: number,
) {
  const board = buildTeams(room, snap, league),
    news = buildNews(room, snap, league),
    book = buildBook(room, snap, league);
  const week = requested ?? news.week;
  if (week < 0 || week > news.week)
    throw new ReviewError("Choose a week through Week " + news.week + ".");
  const scouts = board.teams.map((t) => scout(board, t.name, stats)!);
  const games = [];
  for (const e of book.events.filter(
    (e) => e.week === week && e.status !== "void" && e.status !== "review",
  )) {
    const away = e.away.name,
      home = e.home.name;
    const game = snap.schedule.data.find(
      (g) =>
        g.kind === "user_vs_user" &&
        g.season === news.season &&
        weekNumber(g.displayed_week, g.season) === week &&
        teamKey(g.away.team) === teamKey(away) &&
        teamKey(g.home.team) === teamKey(home),
    );
    if (!game) continue;
    const m = room.genesisPicks?.matchups.find((t) => matches(t, game, week));
    const draft =
      e.line && !game.played
        ? preview(board, stats, away, home, e.line.spread, e.line.total)
        : null;
    const projection =
      m && teamKey(m.awayTeam) === teamKey(away)
        ? (m.forecast ?? draft?.prediction)
        : draft?.prediction;
    const final =
      e.status === "final" &&
      news.games.find(
        (f) =>
          f.pvp &&
          f.week === week &&
          f.away.name === away &&
          f.home.name === home,
      );
    games.push({
      away,
      home,
      label: m?.displayLine ?? null,
      disconnect:m?.ruling?.kind==="accept",
      ats:
        m?.status === "settled" && m.atsWinner
          ? m.atsWinner === "push"
            ? "Push"
            : m.atsWinner === "away"
              ? m.awayTeam
              : m.homeTeam
          : null,
      series: recordedSeries(room, away, home, week),
      angle: draft?.angle,
      projection,
      saved: !!m?.forecast,
      final: final ? { away: final.away.score, home: final.home.score } : null,
      info: null as ReturnType<typeof recap>,
      game,
    });
  }
  for (let i = 0; i < games.length; i += 4)
    await Promise.all(
      games.slice(i, i + 4).map(async (r) => {
        if (r.disconnect||!r.final || !r.game.has_box_score) return;
        try {
          const g = r.game;
          r.info = recap(
            g,
            await source.api.getGame(g.key, { season: g.season }),
            league,
            news.version,
            new Map([
              [g.away.team_key, r.away],
              [g.home.team_key, r.home],
            ]),
            r.projection,
          );
        } catch {
          /* A late box score will populate on refresh. */
        }
      }),
    );
  return {
    week,
    current: news.week,
    season: news.season,
    fresh: news.fresh,
    scouts,
    games: games.map(({ game, ...g }) => ({ ...g, id: game.key })),
  };
}
export type GameDay = Awaited<ReturnType<typeof gameDay>>;
