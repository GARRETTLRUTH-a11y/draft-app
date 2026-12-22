import { lineWeek } from "./modelReport";
import { decisions, findRuling, officialScore, pendingRuling } from "./rulings";
import { previousCoach } from "./coachAt";
import { cpuAt } from "./autopilot";
import { teamKey, weekNumber, ReviewError } from "./dynasty";
import { inaugural, type HistorySource } from "./historySource";
import type { SeasonData } from "./season";
import type { Participant, Result } from "./records";
import type { readSnapshot } from "./readDynasty";
import { validFinal } from "./sportsbook";
import { buildTeams } from "./teamDashboard";
import { buildNews } from "./newsroom";
import type { HistoryTeam, GameSide } from "cfb27-dynasty";

const clean = (s?: string) => s?.trim().replace(/\s+/g, " ").slice(0, 64) || "";
const pair = (a: string, b: string) =>
  [teamKey(a), teamKey(b)].sort().join("/");
function order(s: string, year: number) {
  const w = weekNumber(s, year);
  if (w !== null && w <= 15) return w;
  if (/conference champ|^ccg$|^(sec|acc|big (ten|12)) champ/i.test(s))
    return 16;
  if (/first round|round 1|1st round/i.test(s)) return 17;
  if (/quarterfinal|quarter-final|bowl/i.test(s)) return 18;
  if (/semifinal|semi-final/i.test(s)) return 19;
  if (/national champ|^natty$/i.test(s)) return 20;
  return null;
}
export function coachName(value?: string) {
  const n = clean(value);
  return !n ||
    /^(?:cpu|unknown|n\/?a|none|null|pc-sync-01|user|vacant|\d{12,})$|[<>@]/i.test(
      n,
    )
    ? null
    : n;
}
type Snap = Awaited<ReturnType<typeof readSnapshot>>;
export function leagueHistory(
  room: SeasonData,
  snap: Snap,
  archive: HistorySource,
  league: number,
) {
  const { season, week, teams, syncedAt, fresh } = buildTeams(
    room,
    snap,
    league,
  );
  if (archive.seasons[0]?.year !== season)
    throw new ReviewError("Schedule year changed. Refresh the history.");
  const names = new Map<string, string>();
  const coaches = new Map<string, string>();
  const current = new Map<string, string>();
  const school = (s: string) => {
    const k = teamKey(s);
    if (!names.has(k)) names.set(k, clean(s));
    return names.get(k)!;
  };
  const coach = (s?: string) => {
    const n = coachName(s);
    if (!n) return null;
    const k = n.toLowerCase();
    if (!coaches.has(k)) coaches.set(k, n);
    return coaches.get(k)!;
  };
  for (const p of room.players)
    if (p.team) {
      const n = coach(p.name);
      school(p.team);
      if (n) current.set(teamKey(p.team), n);
    }
  for (const t of snap.standings!.data) school(t.name);
  const skipped = {
    undated: 0,
    unusable: 0,
    duplicate: 0,
    conflicting: 0,
    voided: 0,
    superseded: 0,
  };
  const voided = (room.genesisPicks?.matchups ?? []).filter(
    (m) => !m.cpuOnly && m.status === "voided" && !m.ruling?.winner,
  );
  const apiYears = new Set(archive.seasons.map((s) => s.year));
  const candidates: Result[] = [];
  const add = (g: Result) => {
    const k = pair(g.a.team, g.b.team);
    const decision = findRuling(room, g.year, g.order, g.a.team, g.b.team);
    if (decision && pendingRuling(decision)) return;
    if (decision?.ruling?.winner && !g.awarded) return;
    if (
      !teamKey(g.a.team) ||
      !teamKey(g.b.team) ||
      teamKey(g.a.team) === teamKey(g.b.team) ||
      !validFinal({ away: g.a.score, home: g.b.score }) ||
      (!g.a.human && !g.b.human) ||
      (g.a.coach && g.a.coach === g.b.coach)
    ) {
      skipped.unusable++;
      return;
    }
    if (
      voided.some(
        (m) =>
          m.seasonYear === g.year &&
          pair(m.awayTeam, m.homeTeam) === k &&
          (m.seasonWeek != null
            ? m.seasonWeek - 1 === g.order
            : (order(m.stage || "", g.year) ?? g.order) === g.order),
      )
    ) {
      skipped.voided++;
      return;
    }
    candidates.push(g);
  };
  const currentGames =
    week !== null && week <= 15 ? buildNews(room, snap, league).games : null;
  for (const s of archive.seasons) {
    const yr = s.year;
    const conf = new Map(
      s.standings?.data.map((t) => [teamKey(t.name), t.conference]),
    );
    const side = (p: GameSide): Participant => {
      const human =
        p.user_id >= 0 && p.user_name?.toLowerCase() !== "pc-sync-01";
      const key = teamKey(p.team);
      const matched =
        yr === season &&
        snap.members.data.some(
          (m) =>
            m.team_key === p.team_key &&
            m.user_id === p.user_id &&
            teamKey(m.team_name) === key,
        );
      return {
        team: school(p.team),
        coach: human
          ? matched
            ? (current.get(key) ?? coach(p.user_name))
            : coach(p.user_name)
          : null,
        score: p.score,
        conference: conf.get(key) ?? null,
        human,
      };
    };
    for (const g of s.schedule.data) {
      if (g.season !== yr || g.kind === "cpu_vs_cpu") continue;
      const w = order(g.displayed_week, yr) ?? order(g.bowl_name || "", yr);
      if (w === null || (yr === season && week !== null && w > week)) continue;
      const match = findRuling(room, yr, w, g.away.team, g.home.team);
      const approved = officialScore(match, g.away.team);
      const ruling = match?.ruling;
      const awarded = !!ruling?.winner;
      if (!g.played && !approved) continue;
      if (
        awarded &&
        teamKey(ruling!.winner) !==
          teamKey(g.away.score > g.home.score ? g.away.team : g.home.team)
      )
        continue;
      if (
        !approved &&
        !awarded &&
        yr === season &&
        currentGames &&
        !currentGames.some(
          (r) =>
            r.week === w &&
            r.away.key === g.away.team_key &&
            r.home.key === g.home.team_key &&
            r.away.score === g.away.score &&
            r.home.score === g.home.score,
        )
      )
        continue;
      const a = side(g.away),
        b = side(g.home);
      if (approved) {
        a.score = approved.away;
        b.score = approved.home;
      }
      for (const side of [a, b]) {
        const prior = previousCoach(room, side.team, yr, w);
        if (prior !== undefined && side.human) {
          side.coach = prior;
          side.human = !!prior;
        }
      }
      if (yr === room.seasonYear)
        for (const school of [a, b])
          if (cpuAt(room, school.team, w + 1)) {
            school.human = false;
            school.coach = null;
          }
      if (
        yr === season &&
        ![a, b].some(
          (t) =>
            t.human &&
            (current.has(teamKey(t.team)) ||
              !!previousCoach(room, t.team, yr, w)),
        )
      )
        continue;
      add({
        year: yr,
        order: w,
        stage: w <= 15 ? "Week " + w : clean(g.bowl_name || g.displayed_week),
        a,
        b,
        pvp: a.human && b.human,
        source: "Dynasty",
        ...(ruling
          ? {
              awarded,
              ruling:
                decisions[ruling.kind] +
                " · EA " +
                (g.played
                  ? g.away.team +
                    " " +
                    g.away.score +
                    "–" +
                    g.home.score +
                    " " +
                    g.home.team
                  : "pending"),
            }
          : {}),
      });
    }
  }
  const titles = [] as {
    year: number;
    national: boolean;
    conference: string;
    winner: string;
    loser: string;
    score: string;
    user: boolean;
    runnerUser: boolean;
    record: string;
  }[];
  const awards = [] as {
    year: number;
    title: string;
    name: string;
    team: string;
    position: string;
    user: boolean;
  }[];
  const seen = new Set<string>();
  for (const h of archive.honors ?? []) {
    if (
      !Number.isInteger(h.season) ||
      h.season < inaugural ||
      h.season > season ||
      !h.team?.name
    )
      continue;
    const year = h.season,
      winner = school(h.team.name);
    if (h.kind === "award" && h.name) {
      const id = [year, h.title, h.name, winner].join("/");
      if (!seen.has(id))
        awards.push({
          year,
          title: clean(h.title),
          team: winner,
          name: clean(h.name),
          position: clean(h.position),
          user: !!h.team.user,
        });
      seen.add(id);
      continue;
    }
    const national = h.kind === "national_championship";
    if (
      (!national && h.kind !== "conference_championship") ||
      !h.opponent?.name
    )
      continue;
    const loser = school(h.opponent.name);
    const id = [year, h.kind, pair(winner, loser)].join("/");
    if (seen.has(id)) continue;
    seen.add(id);
    const valid =
      validFinal({ away: h.team.score!, home: h.opponent.score! }) &&
      h.team.score! > h.opponent.score!;
    titles.push({
      year,
      national,
      conference: clean(h.conference),
      winner,
      loser,
      score: valid ? h.team.score + "–" + h.opponent.score : "",
      record: clean(h.team.record),
      user: !!h.team.user,
      runnerUser: !!h.opponent.user,
    });
    if (!valid || (!h.team.user && !h.opponent.user)) continue;
    const make = (t: HistoryTeam) => ({
      team: school(t.name),
      coach: null,
      human: !!t.user,
      score: t.score!,
      conference: national ? null : clean(h.conference),
    });
    add({
      year,
      stage: national ? "National championship" : "Conference championship",
      order: national ? 20 : 16,
      a: make(h.team),
      b: make(h.opponent),
      pvp: !!h.team.user && !!h.opponent.user,
      source: "Championship",
    });
  }
  // The schedule takes precedence for an entire synced season. Never fill a
  // current-week gap from an older chat extraction or assign past schools to today's owners.
  for (const g of room.genesisHistory?.games ?? []) {
    const year = g.seasonYear;
    if (!year || !Number.isInteger(year) || year < inaugural || year > season) {
      skipped.undated++;
      continue;
    }
    if (apiYears.has(year)) {
      skipped.superseded++;
      continue;
    }
    const w = order(clean(g.stage), year);
    const pvp = g.gameType === "pvp",
      x = coach(g.playerA),
      y = coach(g.playerB);
    if (w === null || (!pvp && (g.gameType !== "cpu" || !!x === !!y))) {
      skipped.unusable++;
      continue;
    }
    add({
      year,
      stage: w <= 15 ? "Week " + w : clean(g.stage),
      order: w,
      pvp,
      source: "Room",
      a: {
        team: school(g.teamA),
        coach: x,
        score: g.scoreA,
        human: pvp || !!x,
        conference: null,
      },
      b: {
        team: school(g.teamB),
        coach: y,
        score: g.scoreB,
        human: pvp || !!y,
        conference: null,
      },
    });
  }
  const verified = new Map<string, Result>(),
    conflicts = new Set<string>();
  for (const g of candidates) {
    const key = [g.year, g.order, pair(g.a.team, g.b.team)].join("/");
    const prior = verified.get(key);
    if (!prior) {
      verified.set(key, g);
      continue;
    }
    const [x, y] = prior.a.team === g.a.team ? [g.a, g.b] : [g.b, g.a];
    if (
      prior.a.score !== x.score ||
      prior.b.score !== y.score ||
      prior.pvp !== g.pvp
    ) {
      if (prior.source === "Room") conflicts.add(key);
      skipped.conflicting++;
      continue;
    }
    for (const [p, q] of [
      [prior.a, x],
      [prior.b, y],
    ]) {
      if (!p.human) continue;
      if (p.coach && q.coach && p.coach !== q.coach) {
        if (prior.source === "Room") conflicts.add(key);
        else if (prior.source === "Championship") p.coach = null;
      } else p.coach ??= q.coach;
    }
    skipped.duplicate++;
  }
  // A school or a coach cannot play two different opponents in one week.
  const occupied = new Map<string, string>();
  for (const [id, g] of verified) {
    for (const t of [g.a, g.b]) {
      if (!t.human) continue;
      for (const subject of [
        "school/" + teamKey(t.team),
        ...(t.coach ? ["coach/" + t.coach] : []),
      ]) {
        const slot = [g.year, g.order, subject].join("/");
        const other = occupied.get(slot);
        if (other && other !== id) {
          if (verified.get(other)?.source === "Room") conflicts.add(other);
          if (g.source === "Room") conflicts.add(id);
        }
        occupied.set(slot, id);
      }
    }
  }
  skipped.conflicting += conflicts.size;
  const games = [...verified]
    .filter(([k]) => !conflicts.has(k))
    .map(([, g]) => g)
    .sort((a, b) => a.year - b.year || a.order - b.order);
  titles.sort(
    (a, b) =>
      b.year - a.year ||
      Number(b.national) - Number(a.national) ||
      a.conference.localeCompare(b.conference),
  );
  return {
    season,
    week,
    syncedAt,
    fresh,
    schools: teams.length,
    rulings: (room.genesisPicks?.matchups || []).flatMap((m) => {
      const r = m.ruling;
      if (!r || pendingRuling(m)) return [];
      const w = lineWeek(m);
      const game = archive.seasons
        .find((s) => s.year === m.seasonYear)
        ?.schedule.data.find(
          (g) =>
            g.played &&
            order(g.displayed_week, m.seasonYear) === w &&
            pair(g.away.team, g.home.team) === pair(m.awayTeam, m.homeTeam),
        );
      const score = officialScore(m, m.awayTeam);
      return [
        {
          year: m.seasonYear,
          week: w,
          away: m.awayTeam,
          home: m.homeTeam,
          decision: decisions[r.kind],
          note: r.note,
          clock: r.clock,
          quarter: r.quarter,
          stream: r.stream,
          at: r.at,
          result: score
            ? m.awayTeam +
              " " +
              score.away +
              "–" +
              score.home +
              " " +
              m.homeTeam
            : r.winner
              ? r.winner + " wins · bets void"
              : "Game voided",
          ea: game
            ? game.away.team +
              " " +
              game.away.score +
              "–" +
              game.home.score +
              " " +
              game.home.team
            : "Pending",
        },
      ];
    }),
    games,
    titles,
    awards,
    skipped,
    missing: archive.missing,
    honorsAvailable: !!archive.honors,
    apiYears: [...apiYears],
  };
}
export type LeagueHistory = ReturnType<typeof leagueHistory>;
