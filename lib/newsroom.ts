import {findRuling,officialScore,pendingRuling} from "./rulings";
import { modelReport, reportSummary } from "./modelReport";
import { cpuAt } from "./autopilot";
import type { Game, GameSide, Standing } from "cfb27-dynasty";
import type { SeasonData } from "./season";
import type { readSnapshot } from "./readDynasty";
import type { Center } from "./recruiting";
import { teamKey, weekNumber, ReviewError } from "./dynasty";
import { buildBook } from "./bookSnapshot";
import { validFinal } from "./sportsbook";

type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;
type School = Pick<
  Standing,
  | "name"
  | "conference"
  | "overall"
  | "offense"
  | "defense"
  | "team_key"
  | "wins"
  | "losses"
>;
type Side = {
  name: string;
  key: number;
  score: number;
  poll: number | null;
  player: boolean;
  auto?: boolean;
};
type Final = {
  disconnect?:boolean;
  week: number;
  away: Side;
  home: Side;
  pvp: boolean;
  upset: boolean;
};
export type Story = { title: string; text: string };
export type Edition = {
  season: number;
  week: number;
  version: number;
  checkedAt: number;
  stories: Story[];
};
export const editionKey = (league: number, id: string, year: number) =>
  ["genesis-news-preview-v2", league, id, year].join("-");
const safe = (s: string) =>
  s
    .replace(/[<>@_*~|\r\n`\\]/g, " ")
    .trim()
    .slice(0, 90);
const round = (n: number) => Math.round(n * 10) / 10;
function side(s: GameSide, names: Map<number, string>): Side {
  return {
    name: names.get(s.team_key) || s.team,
    player:
      names.has(s.team_key) &&
      s.user_id >= 0 &&
      s.user_name?.toLowerCase() !== "pc-sync-01",
    key: s.team_key,
    score: s.score,
    poll:
      s.rank_at_game &&
      Number.isInteger(s.rank_at_game) &&
      s.rank_at_game > 0 &&
      s.rank_at_game <= 25
        ? s.rank_at_game
        : null,
  };
}
export const winner = (g: Final) =>
  g.away.score > g.home.score ? g.away : g.home;
export const loser = (g: Final) =>
  g.away.score > g.home.score ? g.home : g.away;
export const scoreLine = (g: Final) => {
  const w = winner(g),
    l = loser(g);
  const label = (s: Side) => (s.poll ? "#" + s.poll + " " : "") + safe(s.name);
  return label(w) + " " + w.score + "–" + l.score + " " + label(l);
};
function completed(
  room: SeasonData,
  snap: Snapshot,
  week: number,
  names: Map<number, string>,
  excluded: Set<string>,
) {
  const finals: Final[] = [];
  const issues = {
    invalidScore: 0,
    identity: 0,
    conflictingScores: 0,
    doubleBooked: 0,
    involvedGenesis: 0,
  };
  const seen = new Map<string, Game>(),
    conflicts = new Set<string>();
  const opponents = new Map<string, string>();
  const season = snap.schedule.season;
  const rows = new Map(snap.standings!.data.map((s) => [s.team_key, s]));
  for (const raw of snap.schedule.data) {
    const w = weekNumber(raw.displayed_week, season);
    if (raw.season !== season || w === null || w > week) continue;
    const match=findRuling(room,season,w,raw.away.team,raw.home.team);
    if(match&&pendingRuling(match))continue;
    const score=officialScore(match,raw.away.team);
    if(!raw.played&&!score)continue;
    const g=score?{...raw,away:{...raw.away,score:score.away},home:{...raw.home,score:score.home}}:raw;
    const pair = [season, w, g.away.team_key, g.home.team_key].join("-");
    if (excluded.has(pair)) continue;
    const prev = seen.get(pair);
    if (
      !validFinal({ away: g.away.score, home: g.home.score }) ||
      g.home.team_key === g.away.team_key ||
      [g.away, g.home].some(
        (s) =>
          !s.team ||
          !Number.isInteger(s.team_key) ||
          (names.has(s.team_key) &&
            teamKey(names.get(s.team_key)) !== teamKey(s.team)),
      ) ||
      (prev &&
        (prev.away.score !== g.away.score || prev.home.score !== g.home.score))
    ) {
      if (!validFinal({ away: g.away.score, home: g.home.score }))
        issues.invalidScore++;
      else if (prev) issues.conflictingScores++;
      else issues.identity++;
      conflicts.add(pair);
      continue;
    }
    if (prev) continue;
    seen.set(pair, g);
    // Generic FCS entries without standings can stand in for multiple opponents.
    for (const s of [g.away, g.home]) {
      if (!rows.has(s.team_key)) continue;
      const slot = w + "/" + s.team_key;
      const previous = opponents.get(slot);
      if (previous && previous !== pair) {
        issues.doubleBooked++;
        conflicts.add(previous);
        conflicts.add(pair);
      }
      opponents.set(slot, pair);
    }
  }
  for (const [key, g] of seen) {
    if (conflicts.has(key)) continue;
    const away = side(g.away, names),
      home = side(g.home, names);
    const stage = weekNumber(g.displayed_week, season)! + 1;
    for (const s of [away, home])
      if (cpuAt(room, s.name, stage)) {
        s.player = false;
        s.auto = true;
      }
    const [w, l] = away.score > home.score ? [away, home] : [home, away];
    const ruling=findRuling(room,season,stage-1,away.name,home.name);
    finals.push({
      ...(ruling?.ruling?.kind==="accept"?{disconnect:true}:{}),
      week: weekNumber(g.displayed_week, season)!,
      away,
      home,
      pvp:
        g.kind === "user_vs_user" &&
        away.player &&
        home.player &&
        names.has(away.key) &&
        names.has(home.key),
      upset: !!l.poll && (!w.poll || w.poll > l.poll),
    });
  }
  for (const key of conflicts) {
    const [, , away, home] = key.split("-");
    if (names.has(Number(away)) || names.has(Number(home)))
      issues.involvedGenesis++;
  }
  return { finals, skipped: conflicts.size, issues };
}
function rank(schools: School[], all: Final[], through: number) {
  const byTeam = new Map<number, Final[]>();
  for (const g of all) {
    if (g.week > through) continue;
    for (const s of [g.away, g.home]) {
      const list = byTeam.get(s.key) ?? [];
      list.push(g);
      byTeam.set(s.key, list);
    }
  }
  const ranked = schools
    .map((t) => {
      const id = t.team_key;
      const games = byTeam.get(id) ?? [];
      let wins = 0,
        weighted = 0,
        weight = 0,
        totalMargin = 0,
        pvpWins = 0,
        pvpGames = 0;
      const schedule = games
        .map((g) => {
          const [us, other] =
            g.away.key === id ? [g.away, g.home] : [g.home, g.away];
          const won = us.score > other.score;
          const factor = g.pvp ? 2 : 1;
          wins += Number(won);
          weight += factor;
          weighted += factor * Number(won);
          totalMargin +=
            factor * Math.max(-21, Math.min(21, us.score - other.score));
          if (g.pvp) {
            pvpGames++;
            pvpWins += Number(won);
          }
          const rest = (byTeam.get(other.key) ?? []).filter(
            (r) => r.home.key !== id && r.away.key !== id,
          );
          const oppWins = rest.filter(
            (r) => winner(r).key === other.key,
          ).length;
          return {
            week: g.week,
            poll: other.poll, ourPoll: us.poll,
            opponent: other.name,
            player: us.player,
            opponentPlayer: other.player,
            opponentAuto: other.auto,
            home: g.home.key === id,
            won,
            us: us.score,
            them: other.score,
            pvp: g.pvp,
            oppWins,
            oppLosses: rest.length - oppWins,
            strength: (oppWins + 1) / (rest.length + 2),
          };
        })
        .sort((a, b) => b.week - a.week);
      const sos = games.length
        ? schedule.reduce((s, g) => s + g.strength, 0) / games.length
        : 0.5;
      const margin = weight ? totalMargin / weight : 0;
      const rating =
        Number.isInteger(t.overall) && t.overall > 0 && t.overall <= 99
          ? t.overall
          : null;
      const parts = {
        record: (45 * (weighted + 1)) / (weight + 2),
        schedule: 25 * sos,
        margin: (20 * (margin + 21)) / 42,
        roster: (rating ?? 75) * 0.1,
      };
      const score = round(Object.values(parts).reduce((a, b) => a + b, 0));
      return {
        name: t.name,
        conference: t.conference,
        overall: rating,
        offense: t.offense,
        defense: t.defense,
        wins,
        losses: games.length - wins,
        pvpWins,
        pvpLosses: pvpGames - pvpWins,
        score,
        sos: games.length ? round(sos * 100) : null,
        margin: round(margin),
        schedule,
        parts: {
          record: round(parts.record),
          schedule: round(parts.schedule),
          margin: round(parts.margin),
          roster: round(parts.roster),
        },
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.pvpWins - a.pvpWins ||
        b.wins - a.wins ||
        a.name.localeCompare(b.name),
    );
  return ranked.map((r, i) => ({ ...r, rank: i + 1 }));
}
function inputs(
  room: SeasonData,
  snap: Snapshot,
  league: number,
  now = Date.now(),
) {
  const book = buildBook(room, snap, league, now);
  const { week } = book;
  if (week === null || week > 15)
    throw new ReviewError("The newsroom covers regular-season Weeks 0–15.");
  const schools = book.schools.map((name) => {
    const standing = snap.standings!.data.find(
      (s) => teamKey(s.name) === teamKey(name),
    )!;
    return { ...standing, name };
  });
  const names = new Map(schools.map((t) => [t.team_key, t.name]));
  const excluded = new Set(
    book.events
      .filter((e) => e.status === "void" || e.status === "review")
      .map((e) => e.id),
  );
  const { finals, skipped, issues } = completed(
    room,
    snap,
    week,
    names,
    excluded,
  );
  // A void is an intentional exclusion. Compare with the provider's full
  // record only when both sides and the exact win/loss outcome reconcile.
  const voided = book.events
    .filter((e) => e.status === "void")
    .map((e) => ({ week: e.week, away: e.away.name, home: e.home.name }));
  const explained = new Set<string>();
  if (voided.length) {
    const withVoids = completed(
      room,
      snap,
      week,
      names,
      new Set(
        book.events.filter((e) => e.status === "review").map((e) => e.id),
      ),
    );
    const counted = withVoids.finals.filter((g) =>
      voided.some(
        (e) =>
          e.week === g.week && e.away === g.away.name && e.home === g.home.name,
      ),
    );
    const verified = (s: School) => {
      const ourGames = finals.filter(
        (g) => g.away.key === s.team_key || g.home.key === s.team_key,
      );
      const wins = ourGames.filter((g) => winner(g).key === s.team_key).length;
      const extraWins = counted.filter(
        (g) => winner(g).key === s.team_key,
      ).length;
      const extraLosses = counted.filter(
        (g) => loser(g).key === s.team_key,
      ).length;
      return (
        extraWins + extraLosses > 0 &&
        s.wins === wins + extraWins &&
        s.losses === ourGames.length - wins + extraLosses
      );
    };
    if (!withVoids.issues.involvedGenesis && counted.length === voided.length) {
      const tiedTeams = schools.filter((s) =>
        counted.some(
          (g) => g.away.key === s.team_key || g.home.key === s.team_key,
        ),
      );
      if (tiedTeams.every(verified))
        for (const team of tiedTeams) explained.add(team.name);
    }
  }
  return {
    ...book,
    week,
    schools,
    names,
    excluded,
    finals,
    skipped,
    issues,
    voided,
    explained,
  };
}

export function rankingWeeks(
  room: SeasonData,
  snap: Snapshot,
  league: number,
  now = Date.now(),
) {
  const { week, season, version, schools, finals, explained } = inputs(
    room,
    snap,
    league,
    now,
  );
  return Array.from({ length: week + 1 }, (_, w) => ({
    season,
    week: w,
    version,
    asOf: now,
    rebuilt: w !== week,
    rows: rank(schools, finals, w).map(
      ({ name, wins, losses, score, rank, sos }) => {
        const official = schools.find((t) => t.name === name)!;
        const mismatch =
          w === week &&
          !explained.has(name) &&
          (official.wins !== wins || official.losses !== losses);
        return {
          name,
          wins,
          losses,
          score,
          rank,
          sos,
          ...(mismatch ? { provisional: true } : {}),
        };
      },
    ),
  }));
}

export function buildNews(
  room: SeasonData,
  snap: Snapshot,
  league: number,
  now = Date.now(),
) {
  const {
    week,
    season,
    version,
    fresh,
    syncedAt,
    schools,
    names,
    excluded,
    finals,
    skipped,
    issues,
    voided,
    explained,
    ...book
  } = inputs(room, snap, league, now);
  const games = finals
    .filter((g) => names.has(g.away.key) || names.has(g.home.key))
    .sort(
      (a, b) =>
        b.week - a.week ||
        Number(b.pvp) - Number(a.pvp) ||
        a.away.name.localeCompare(b.away.name),
    );
  // Only public schedule details. Never copy future scores or account IDs.
  const knownTeams=new Set(snap.standings!.data.map(t=>t.team_key));
  const scoringBefore=(key:number,n:number)=>{
    if(!knownTeams.has(key))return null;
    const prior=finals.filter(f=>f.week<n && (f.away.key===key || f.home.key===key));
    if(!prior.length)return null;
    const points=prior.reduce((total,f)=>total+(f.away.key===key?f.away.score:f.home.score),0);
    return Number((points/prior.length).toFixed(1));
  };
  const fixtures = snap.schedule.data.flatMap(g=>{
    const n = weekNumber(g.displayed_week,season);
    if(g.season!==season || n===null || n>week+1 || g.away.team_key===g.home.team_key ||
      ![g.away,g.home].some(s=>names.has(s.team_key)) ||
      [g.away,g.home].some(s=>!s.team || (names.has(s.team_key) && teamKey(names.get(s.team_key))!==teamKey(s.team))) ||
      excluded.has([season,n,g.away.team_key,g.home.team_key].join("-")))return [];
    return [{week:n,away:g.away.team_key,home:g.home.team_key,awayAvg:scoringBefore(g.away.team_key,n),homeAvg:scoringBefore(g.home.team_key,n),awayName:names.get(g.away.team_key)||g.away.team,homeName:names.get(g.home.team_key)||g.home.team}];
  });
  const prior = rank(schools, finals, week - 1);
  const lastWeek=week>0 && games.some(g=>g.week<week-1)?rank(schools,finals,week-2):[];
  const opening=week>0?prior.map(t=>{
    const standing=snap.standings!.data.find(s=>teamKey(s.name)===teamKey(t.name));
    const poll=standing?.rank;
    return {name:t.name,rank:t.rank,wins:t.wins,losses:t.losses,overall:t.overall,
      national:poll&&poll>0&&poll<=25?poll:null,
      auto:cpuAt(room,t.name,week+1),pvpWins:t.pvpWins,pvpLosses:t.pvpLosses,
      schedule:t.schedule,last:lastWeek.find(l=>l.name===t.name)?.rank??null};
  }):[];
  const priorKnown = games.some((g) => g.week < week);
  const rankings = rank(schools, finals, week).map((team) => {
    const then = prior.find((t) => t.name === team.name)!;
    const official = schools.find((t) => t.name === team.name)!;
    return {
      ...team,
      auto: cpuAt(room, team.name, week + 1),
      change: priorKnown ? then.rank - team.rank : null,
      standing: { wins: official.wins, losses: official.losses },
      voidAdjusted: explained.has(team.name),
      mismatch:
        !explained.has(team.name) &&
        (official.wins !== team.wins || official.losses !== team.losses),
    };
  });
  const mismatches = rankings.filter((t) => t.mismatch).length;
  const slot = (name: string) => prior.find((t) => t.name === name)!.rank;
  // Freeze the selection against the pre-week results, even after the first final.
  const candidates = book.events
    .filter(
      (e) => e.week === week && e.status !== "review" && e.status !== "void",
    )
    .map((e) => {
      const a = slot(e.away.name),
        h = slot(e.home.name);
      const picked =
        room.genesisPicks?.matchups.some(
          (m) =>
            m.isGameOfWeek &&
            m.seasonYear === season &&
            (m.seasonWeek == null
              ? weekNumber(m.stage || "", season) === week
              : m.seasonWeek === week + 1) &&
            [m.awayTeam, m.homeTeam].map(teamKey).sort().join("/") ===
              [e.away.name, e.home.name].map(teamKey).sort().join("/"),
        ) ?? false;
      return { e, picked, priority: a + h + Math.abs(a - h) / 2 };
    })
    .sort(
      (a, b) =>
        Number(b.picked) - Number(a.picked) ||
        a.priority - b.priority ||
        a.e.id.localeCompare(b.e.id),
    );
  const featured = candidates[0];
  const highlight = featured
    ? (() => {
        const { e, picked } = featured;
        const away = rankings.find((t) => t.name === e.away.name)!,
          home = rankings.find((t) => t.name === e.home.name)!;
        const mismatch = (x: typeof away, y: typeof away) =>
          x.offense - y.defense;
        const [off, def] =
          mismatch(away, home) >= mismatch(home, away)
            ? [away, home]
            : [home, away];
        const edge = mismatch(off, def);
        const angle = [off.offense, def.defense].every((n) => n > 0 && n <= 99)
          ? edge === 0
            ? safe(off.name) +
              "’s offense and " +
              safe(def.name) +
              "’s defense are both rated " +
              off.offense +
              "."
            : safe(edge > 0 ? off.name : def.name) +
              (edge > 0 ? "’s offense" : "’s defense") +
              " holds a " +
              Math.abs(edge) +
              "-point ratings edge over " +
              safe(edge > 0 ? def.name : off.name) +
              (edge > 0 ? "’s defense." : "’s offense.")
          : "";
        return {
          away: away.name,
          home: home.name,
          picked,
          neutral: e.neutral,
          score: e.score,
          kickoff: e.kickoff,
          angle,
          locked: e.status === "locked" || (!!e.kickoff && e.kickoff <= now),
        };
      })()
    : null;
  const stories: Story[] = [];
  const heading = "Genesis · " + season + " · Week ";
  const upsets = games.filter((g) => g.upset);
  if (fresh) {
    if (!mismatches)
      stories.push({
        title: "Genesis power rankings",
        text: [
          "**" + heading + week + " · Power rankings**",
          ...rankings.map(
            (r) =>
              r.rank +
              ". " +
              safe(r.name) +
              " (" +
              r.wins +
              "–" +
              r.losses +
              ") · " +
              r.score.toFixed(1) +
              (r.change
                ? " · " + (r.change > 0 ? "↑" : "↓") + Math.abs(r.change)
                : ""),
          ),
        ].join("\n"),
      });
    if (highlight && !highlight.score && !highlight.locked) {
      const h = highlight;
      const team = (name: string) => {
        const r = rankings.find((t) => t.name === name)!;
        return safe(name) + " (" + r.wins + "–" + r.losses + ")";
      };
      stories.push({
        title: "Game of the week",
        text: [
          "**" + heading + week + " · Game of the week**",
          team(h.away) + (h.neutral ? " vs " : " at ") + team(h.home),
          h.angle,
          h.kickoff
            ? "Kickoff <t:" + Math.floor(h.kickoff / 1000) + ":F>"
            : "Kickoff to be confirmed.",
        ]
          .filter(Boolean)
          .join("\n"),
      });
    }
    for (const w of [week, week - 1]) {
      const results = games.filter((g) => g.week === w);
      if (!results.length) continue;
      const close = [...results].sort(
        (a, b) =>
          Math.abs(a.away.score - a.home.score) -
          Math.abs(b.away.score - b.home.score),
      )[0];
      const widest = [...results].sort(
        (a, b) =>
          Math.abs(b.away.score - b.home.score) -
          Math.abs(a.away.score - a.home.score),
      )[0];
      const headline =
        results.length === 1
          ? scoreLine(close)
          : "Closest finish · " + scoreLine(close);
      const high = [...results].sort(
        (a, b) => b.away.score + b.home.score - a.away.score - a.home.score,
      )[0];
      const pvps = results.filter((g) => g.pvp);
      stories.push({
        title: "Week " + w + " recap",
        text: [
          "**" + heading + w + " · Weekly recap**",
          results.length +
            " confirmed " +
            (results.length === 1 ? "final" : "finals") +
            " · " +
            pvps.length +
            " PvP · " +
            results.filter((g) => g.upset).length +
            " ranked upsets",
          headline,
          widest !== close ? "Biggest margin · " + scoreLine(widest) : "",
          high !== close && high !== widest
            ? "Most points · " + scoreLine(high)
            : "",
          ...pvps
            .filter((g) => g !== close && g !== widest && g !== high)
            .map((g) => "• " + scoreLine(g)),
        ]
          .filter(Boolean)
          .join("\n"),
      });
      for (const g of results.filter((g) => g.upset))
        stories.push({
          title:
            "Upset · " + safe(winner(g).name) + " over " + safe(loser(g).name),
          text:
            "**" +
            heading +
            w +
            " · Upset alert**\n" +
            scoreLine(g) +
            "\nRanks recorded at the game.",
        });
    }
  }
  return {
    season,
    week,
    version,
    fresh,
    syncedAt,
    checkedAt: now,
    modelSummaries: modelReport(room).weeks.map(reportSummary),
    stories,
    highlight,
    fixtures,
    opening,
    rankings,
    games,
    upsets,
    skipped,
    issues,
    voided,
    excluded: excluded.size,
    mismatches,
  };
}
export function headlines(center: Center) {
  const currentWeek = weekNumber(center.week, center.season);
  const recent = center.news
    .filter((n) => n.period === center.boardWeek)
    .slice(0, 4)
    .map((n) => ({
      label: n.kind,
      headline: n.headline,
      detail: n.stars + "★ · " + n.period,
    }));
  const commits = center.rows
    .filter((p) => p.committed && p.school && center.schools.includes(p.school))
    .slice(0, 3)
    .map((p) => ({
      label: p.signed ? "Signed" : "Commitment",
      headline:
        p.name + " " + (p.signed ? "signed with " : "committed to ") + p.school,
      detail:
        p.stars +
        "★ " +
        p.pos +
        (p.rank > 0 ? " · No. " + p.rank + " nationally" : ""),
    }));
  const battles = center.rows
    .filter((p) => p.battle)
    .slice(0, 3)
    .map((p) => ({
      label: "Shared target",
      headline: p.name + " lists " + p.targets.length + " Genesis schools",
      detail: p.stars + "★ " + p.pos + " · " + p.targets.join(", "),
    }));
  return {
    period: center.boardWeek,
    recent,
    commits,
    battles,
    classes: center.tables?.[0],
    schools:
      center.fresh &&
      currentWeek !== null &&
      weekNumber(center.classWeek, center.season) === currentWeek
        ? center.ranks
            .filter((r) => r.genesis)
            .map(({ name, rank, commits }) => ({ name, rank, commits }))
        : [],
  };
}
export type News = ReturnType<typeof buildNews>;
export type NewsFeed = News & {
  recruiting: ReturnType<typeof headlines> | null;
  lastCheck: number | null;
  pause: number | null;
};
