import { modelReport } from "./modelReport";
import { cpuMatch } from "./autopilot";
import type { HistoryEntry, HeismanRank } from "cfb27-dynasty";
import type { TeamDashboard } from "./teamDashboard";
import type { SeasonData, GenesisPickMatchup as Match } from "./season";
import { formatWeekLabel } from "./season";
import { teamKey } from "./dynasty";
import { wagerClosed } from "./weeklyWager";
import { plays, thisWeek } from "./playerWeek";
import { grade, validFinal, priceLabel, signed } from "./sportsbook";
import { pickHistory, ticketResult, tickets } from "./pickLedger";

type Leg = {
  id: string;
  away: string;
  home: string;
  side: "away" | "home";
  points: number;
  label: string;
};
type Future = {
  kind: "national" | "conference" | "perfect" | "heisman";
  id: string;
  name: string;
  school: string;
  conference: string;
  player: string;
  multiple: number;
};
export type BonusTicket = {
  year: number;
  week: number;
  stage: string;
  owner: string;
  team: string;
  stake: number;
  placed: number;
} & ({ kind: "parlay"; legs: Leg[] } | { kind: "future"; future: Future });
export type BonusFeed = {
  board: TeamDashboard;
  history: HistoryEntry[];
  watch: HeismanRank[];
};
type Member = { id: string; team: string };
type Result = "won" | "lost" | "void" | "pending";
const asKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const at = (m: Match) => ({ away: m.finalAwayScore!, home: m.finalHomeScore! });
const names = ["away", "home"] as const;
const dollars = (n: number) => Math.round(n * 100) / 100;
const key = (m: Pick<Match, "awayTeam" | "homeTeam">) =>
  [teamKey(m.awayTeam), teamKey(m.homeTeam)].sort().join("/");
export function futureOptions(feed: BonusFeed, team: string) {
  const options: Future[] = [];
  function add(
    kind: Future["kind"],
    name: string,
    school: string,
    multiple: number,
    conference = "",
    player = "",
  ) {
    if (
      !school ||
      feed.board.teams.some(
        (s) => s.cpu && teamKey(s.name) === teamKey(school),
      ) ||
      teamKey(school) === teamKey(team)
    )
      return;
    options.push({
      kind,
      id: [
        kind,
        teamKey(school),
        asKey(conference),
        asKey(player),
        multiple,
      ].join("/"),
      name,
      school,
      conference,
      player,
      multiple,
    });
  }
  for (const s of feed.board.teams) {
    add("national", "National champion", s.name, 10);
    if (s.conference && !/independent/i.test(s.conference))
      add("conference", s.conference + " champion", s.name, 3, s.conference);
    if (!s.skipped && !s.games.some((g) => g.played && !g.score?.won))
      add("perfect", "Undefeated regular season", s.name, 5);
  }
  for (const p of feed.watch)
    if (p.name && p.player_key > 0)
      add("heisman", "Heisman Trophy", p.team_name, 4, "", p.name);
  return options.filter(
    (o) => options.filter((x) => x.id === o.id).length === 1,
  );
}
function resolveFuture(
  f: Future,
  feed: BonusFeed | null,
  room: SeasonData,
): Result {
  if (!feed || room.seasonYear !== feed.board.season) return "pending";
  if (f.kind === "perfect") {
    const team = feed.board.teams.find(
      (s) => teamKey(s.name) === teamKey(f.school),
    );
    if (!team || team.skipped) return "pending";
    const regular = team.games.filter((g) => g.week !== null && g.week <= 15);
    if (regular.some((g) => g.score?.won === false)) return "lost";
    return room.currentWeek >= 17 &&
      regular.length >= 12 &&
      regular.every((g) => g.score?.won)
      ? "won"
      : "pending";
  }
  const found = feed.history.filter(
    (h) =>
      h.season === room.seasonYear &&
      (f.kind === "national"
        ? h.kind === "national_championship"
        : f.kind === "conference"
          ? h.kind === "conference_championship" &&
            asKey(h.conference) === asKey(f.conference)
          : h.kind === "award" && /heisman/i.test(h.title)),
  );
  const h = found[0];
  if (found.length !== 1 || !h?.team?.name || (f.kind === "heisman" && !h.name))
    return "pending";
  if (teamKey(h.team.name) !== teamKey(f.school)) return "lost";
  return f.kind !== "heisman" || asKey(h.name!) === asKey(f.player)
    ? "won"
    : "lost";
}
function settle(t: BonusTicket, room: SeasonData, feed: BonusFeed | null) {
  let result: Result, label: string, multiple: number;
  if (t.kind === "future") {
    const f = t.future;
    result = resolveFuture(f, feed, room);
    label = [f.name, f.player, f.school].filter(Boolean).join(" · ");
    multiple = f.multiple;
  } else {
    const grades = t.legs.map((l) => {
      const m = room.genesisPicks?.matchups.find(
        (x) =>
          x.id === l.id &&
          x.seasonYear === t.year &&
          x.awayTeam === l.away &&
          x.homeTeam === l.home,
      );
      if (
        !m ||
        m.status === "voided" ||
        (m.scheduledKickoffAt && Date.parse(m.scheduledKickoffAt) <= t.placed)
      )
        return "void";
      if (m.status !== "settled") return "pending";
      return grade(
        { market: "spread", side: l.side, points: l.points, odds: 100 },
        at(m),
      );
    });
    const wins = grades.filter((x) => x === "won").length;
    multiple = 2 ** wins - 1;
    result = grades.includes("lost")
      ? "lost"
      : grades.includes("pending")
        ? "pending"
        : wins
          ? "won"
          : "void";
    label = t.legs.map((l, i) => l.label + " (" + grades[i] + ")").join(" · ");
  }
  return {
    stage: t.stage,
    placed: t.placed,
    kind: t.kind,
    label,
    result,
    stake: t.stake,
    net:
      result === "won" ? t.stake * multiple : result === "lost" ? -t.stake : 0,
  };
}
function weeklyMatches(room: SeasonData) {
  return (room.genesisPicks?.matchups ?? []).filter(
    (m) =>
      !cpuMatch(room, m) &&
      m.seasonYear === room.seasonYear &&
      m.status !== "voided",
  );
}
function spreadRows(m: Match) {
  return tickets(m).filter(
    (p) => p.price.market === "spread" && ticketResult(m, p).result !== "void",
  );
}
function bountyList(matches: Match[]) {
  return matches.flatMap((m) =>
    m.status !== "settled" || !validFinal(at(m))
      ? []
      : spreadRows(m).flatMap((p) => {
          const { stake, result } = ticketResult(m, p);
          if (
            !stake ||
            result !== "won" ||
            p.price.points < 7.5 ||
            p.side !== (at(m).away > at(m).home ? "away" : "home")
          )
            return [];
          return [
            {
              owner: p.discordUserId,
              stage: m.stage || formatWeekLabel(m.seasonWeek ?? 0),
              label:
                (p.side === "away" ? m.awayTeam : m.homeTeam) +
                " " +
                signed(p.price.points) +
                " won outright",
              bonus: 25,
            },
          ];
        }),
  );
}
function eligibility(
  room: SeasonData,
  feed: BonusFeed | null,
  member: Member,
  m: Match,
  now: number,
) {
  const p = spreadRows(m).find(
    (p) => p.discordUserId === member.id && p.wager && p.wager > 0,
  );
  if (
    !feed ||
    !p ||
    !m.watch ||
    wagerClosed(room, m, now) ||
    plays(member.team, m.homeTeam, m.awayTeam) ||
    (m.scheduledKickoffAt && !(Date.parse(m.scheduledKickoffAt) > now))
  )
    return null;
  const team = feed.board.teams.find(
    (t) => teamKey(t.name) === teamKey(m.awayTeam),
  );
  const slate = team?.games.filter(
    (g) =>
      g.week === feed.board.week &&
      teamKey(g.opponent) === teamKey(m.homeTeam) &&
      g.kind === "PvP",
  );
  if (
    !slate ||
    slate.length !== 1 ||
    slate[0].played ||
    !Number.isFinite(p.price.points)
  )
    return null;
  return {
    id: m.id,
    away: m.awayTeam,
    home: m.homeTeam,
    side: p.side,
    points: p.price.points,
    label:
      (p.side === "away" ? m.awayTeam : m.homeTeam) +
      " " +
      signed(p.price.points),
  };
}
export function bettingReport(
  room: SeasonData,
  member: Member | null,
  feed: BonusFeed | null,
  now = Date.now(),
) {
  const matches = weeklyMatches(room),
    mine = member?.id ?? "",
    year = room.seasonYear,
    week = room.currentWeek,
    stage = room.periodLabel?.trim() || formatWeekLabel(week);
  const ats = new Map<
    string,
    {
      school: string;
      wins: number;
      losses: number;
      pushes: number;
      margin: number;
    }
  >();
  const fade = { wins: 0, losses: 0, pushes: 0, even: 0 };
  const splits = matches
    .map((m) => {
      const picks = spreadRows(m);
      const away = picks.filter((p) => p.side === "away").length,
        home = picks.length - away;
      const done = m.status === "settled" && validFinal(at(m));
      const majority = away === home ? null : away > home ? "away" : "home";
      const margin = done ? at(m).away - at(m).home + m.awayLine : 0;
      const winner = !done
        ? null
        : margin === 0
          ? "push"
          : margin > 0
            ? "away"
            : "home";
      if (done) {
        if (!majority) fade.even++;
        else if (winner === "push") fade.pushes++;
        else if (winner === majority) fade.losses++;
        else fade.wins++;
      }
      for (const side of names) {
        const school = side === "away" ? m.awayTeam : m.homeTeam;
        const s = ats.get(teamKey(school)) ?? {
          school,
          wins: 0,
          losses: 0,
          pushes: 0,
          margin: 0,
        };
        if (done) {
          if (winner === "push") s.pushes++;
          else if (winner === side) s.wins++;
          else s.losses++;
          s.margin += side === "away" ? margin : -margin;
        }
        ats.set(teamKey(school), s);
      }
      return {
        id: m.id,
        stage: m.stage || formatWeekLabel(m.seasonWeek ?? 0),
        away: m.awayTeam,
        home: m.homeTeam,
        a: away,
        h: home,
        majority: majority as "away" | "home" | null,
        winner: winner as "away" | "home" | "push" | null,
        line: m.displayLine,
        current: thisWeek(room, m),
        time: m.createdAt,
      };
    })
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) || b.time.localeCompare(a.time),
    );
  const standings = [...ats.values()]
    .map((s) => ({
      ...s,
      pct:
        s.wins + s.losses
          ? Math.round((100 * s.wins) / (s.wins + s.losses))
          : null,
    }))
    .sort(
      (a, b) =>
        (b.pct ?? -1) - (a.pct ?? -1) || b.wins - a.wins || b.margin - a.margin,
    );
  const singles = pickHistory(matches, mine);
  const scored = singles.filter(
    (t) => t.result === "won" || t.result === "lost",
  );
  const won = scored.filter((t) => t.result === "won").length;
  const risk = scored.reduce((s, t) => s + t.stake, 0),
    net = dollars(scored.reduce((s, t) => s + t.net, 0));
  const streak = scored.findIndex((t) => t.result !== scored[0].result);
  const stats = {
    won,
    lost: scored.length - won,
    net,
    roi: risk ? Math.round((net / risk) * 1000) / 10 : null,
    streak: scored.length
      ? (scored[0].result === "won" ? "W" : "L") +
        (streak === -1 ? scored.length : streak)
      : "—",
  };
  const history = singles.map((t) => ({
    stage: t.stage || formatWeekLabel(t.week ?? 0),
    name: t.away + " at " + t.home,
    price:
      (t.price.market === "total"
        ? ""
        : (t.price.side === "away" ? t.away : t.home) + " ") +
      priceLabel(t.price),
    result: t.result,
    net: t.net,
    stake: t.stake,
    final: t.final,
  }));
  const pool = room.bonusTickets?.filter((t) => t.year === year) ?? [];
  const mineOnly = pool.filter((t) => t.owner === mine);
  const graded = mineOnly
    .map((t) => settle(t, room, feed))
    .sort((a, b) => b.placed - a.placed);
  const held = graded
    .filter((t) => t.result === "pending")
    .reduce((s, t) => s + t.stake, 0);
  const allBounties = bountyList(matches);
  const bounties = allBounties
    .filter((t) => t.owner === mine)
    .map((t) => ({ label: t.label, bonus: t.bonus, stage: t.stage }));
  const bonus = bounties.length * 25;
  const available = 500 + bonus + graded.reduce((s, t) => s + t.net, 0) - held;
  const board = feed?.board;
  const synced =
    !!board &&
    board.fresh &&
    board.season === year &&
    board.week !== null &&
    board.week <= 15 &&
    board.week + 1 === week;
  const options =
    synced && member && feed ? futureOptions(feed, member.team) : [];
  const taken = mineOnly.flatMap((t) =>
    t.kind === "future" ? [t.future.kind] : [],
  );
  const futuresOpen = synced && week <= 6;
  const parlayPlaced = mineOnly.some(
    (t) => t.kind === "parlay" && t.week === week,
  );
  const legs =
    !synced || !member || parlayPlaced
      ? []
      : matches.flatMap((m) => eligibility(room, feed, member, m, now) ?? []);
  return {
    year,
    week,
    stage,
    performance: modelReport(room),
    team: member?.team ?? null,
    stats,
    history,
    splits,
    standings,
    fade,
    synced,
    available,
    held,
    bounties,
    bonus,
    graded,
    legs,
    parlayPlaced,
    futuresOpen,
    taken,
    options: futuresOpen ? options.filter((o) => !taken.includes(o.kind)) : [],
  };
}
export type BettingReport = ReturnType<typeof bettingReport>;
export type BonusOrder = {
  year: number;
  week: number;
  team: string;
  stake: number;
} & ({ kind: "future"; id: string } | { kind: "parlay"; legs: Leg[] });
export function lockBonus(
  room: SeasonData,
  member: Member,
  feed: BonusFeed,
  order: BonusOrder,
  now = Date.now(),
) {
  const report = bettingReport(room, member, feed, now);
  if (
    !report.synced ||
    report.week !== order.week ||
    order.year !== report.year ||
    member.team !== order.team
  )
    throw Error("Refresh your team and week before locking.");
  if (
    !Number.isSafeInteger(order.stake) ||
    order.stake < 1 ||
    order.stake > Math.min(100, report.available)
  )
    throw Error("Choose 1–100 available credits.");
  const base = {
    year: report.year,
    week: report.week,
    stage: report.stage,
    owner: member.id,
    team: member.team,
    stake: order.stake,
    placed: now,
  };
  let ticket: BonusTicket;
  if (order.kind === "future") {
    const future = report.options.find((f) => f.id === order.id);
    if (!future) throw Error("That future is unavailable or already locked.");
    ticket = { ...base, kind: "future", future };
  } else {
    if (
      order.kind !== "parlay" ||
      !Array.isArray(order.legs) ||
      order.legs.length < 2 ||
      order.legs.length > 4
    )
      throw Error("Select two to four games.");
    const legs = order.legs.map((l) => {
      const current = report.legs.find(
        (x) =>
          x.id === l?.id &&
          x.side === l.side &&
          x.points === l.points &&
          x.away === l.away &&
          x.home === l.home,
      );
      if (!current) throw Error("A pick changed or closed. Refresh the lines.");
      return current;
    });
    if (
      new Set(legs.map((l) => key({ awayTeam: l.away, homeTeam: l.home })))
        .size !== legs.length
    )
      throw Error("Select distinct games.");
    ticket = { ...base, kind: "parlay", legs };
  }
  return { ...room, bonusTickets: [...(room.bonusTickets ?? []), ticket] };
}
