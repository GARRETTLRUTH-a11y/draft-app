import { filmWeekName } from "./filmWindow";
export type Clip = {
  id: string;
  season: number;
  week: number;
  team: string;
  coach: string;
  player: string;
  title: string;
  match: string;
  note: string;
  digest: string;
  rejected?: boolean;
  drafted?: boolean;
};
export type Ballot = {
  id: string;
  season: number;
  week: number;
  round: number;
  pair: number;
  approved: number;
  wait: boolean;
  ids: string[];
  votes: Record<string, string>;
  opened?: number;
  winner?: string;
  closed?: number;
  announced?: boolean;
  previewSent?: boolean;
  advancedAt?: number;
  tieBreak?: boolean;
  channel?: string;
  sent: string[];
};
export type Vault = {
  clips: Clip[];
  ballots: Ballot[];
  error?: string;
  lease?: number;
};
export type Voter = { id: number; name: string; team: string };
export class FilmError extends Error {}
export const hours48 = 48 * 3600000;
export function requireFilm(test: unknown, message: string): asserts test {
  if (!test) throw new FilmError(message);
}
export function status(b: Ballot, now: number) {
  if (b.winner) return "Final";
  if (!b.opened) return b.wait ? "On Advance" : "Publishing";
  if (!b.round) return b.advancedAt ? "Closed" : "Open";
  return now < b.opened + hours48 ? "Open" : "Closed";
}
export const stage = (b: Pick<Ballot, "round" | "pair" | "week">) =>
  !b.round
    ? filmWeekName(b.week) + " · Play of the Week"
    : b.round === 2
      ? "Play of the Year"
      : (b.round === 4
          ? "Semifinals"
          : b.round === 8
            ? "Quarterfinals"
            : "Round of " + b.round) +
        " · Match " +
        b.pair;
export function scores(b: Ballot) {
  return b.ids
    .map((id) => ({
      id,
      n: Object.values(b.votes).filter((v) => v === id).length,
    }))
    .sort((a, b) => b.n - a.n);
}
// Season stages count preseason. A week N clip votes during game week N+1.
type FilmClock = { seasonYear: number; currentWeek: number };
export function advancedPast(b: Ballot, room: FilmClock) {
  return (
    !b.round &&
    !!b.approved &&
    !!b.opened &&
    !b.winner &&
    !b.advancedAt &&
    (room.seasonYear > b.season ||
      (room.seasonYear === b.season && room.currentWeek >= b.week + 3))
  );
}
export function closeOnAdvance(s: Vault, room: FilmClock, now: number) {
  for (const b of s.ballots) {
    if (!advancedPast(b, room)) continue;
    b.advancedAt = now;
    settle(b, now);
  }
}
export function vote(
  s: Vault,
  bid: string,
  id: string,
  voter: Voter | undefined,
  now: number,
  channel?: string,
  room?: FilmClock,
) {
  const b = s.ballots.find((item) => item.id === bid),
    c = s.clips.find((item) => item.id === id);
  requireFilm(
    b?.approved &&
      b.opened &&
      !b.winner &&
      (!room || !advancedPast(b, room)) &&
      status(b, now) === "Open" &&
      b.ids.includes(id) &&
      c &&
      !c.rejected &&
      (channel === undefined || channel === b.channel),
    "Use the current open ballot.",
  );
  requireFilm(voter?.team, "Only active coaches with a claimed team can vote.");
  requireFilm(
    c.team !== voter.team && c.coach !== voter.name,
    "Choose another coach’s play.",
  );
  b.votes[String(voter.id)] = id;
  return c;
}
// Private selections are not ballots. Only approval creates a deliverable ballot.
export function selectDraft(s: Vault, id: string, season: number, week: number, add: boolean) {
  const c = s.clips.find(t => t.id === id && t.season === season && t.week === week);
  requireFilm(c && !c.rejected, "Check the clip and its week in Film Vault.");
  requireFilm(!s.ballots.some(b => b.season === season && (b.week === week || b.round)),
    "This ballot is locked. No changes were made.");
  if (add && !c.drafted) requireFilm(s.clips.filter(t => t.drafted && !t.rejected &&
    t.season === season && t.week === week).length < 5,
    "Five nominees are already selected. Remove one from the website draft and retry.");
  c.drafted = add;
  return c.drafted;
}
export function approve(
  s: Vault,
  ids: string[],
  year: number,
  week: number,
  wait: boolean,
  now: number,
) {
  requireFilm(
    ids.length >= 2 && ids.length <= 5 && new Set(ids).size === ids.length,
    "Select two to five different nominees.",
  );
  requireFilm(
    !s.ballots.some((b) => b.season === year && (b.week === week || b.round)),
    "This week is already approved or the tournament has started.",
  );
  for (const id of ids)
    requireFilm(
      s.clips.some(
        (c) =>
          c.id === id && !c.rejected && c.season === year && c.week === week,
      ),
      "Check the season, week and nominees.",
    );
  s.ballots.push({
    id: year + "w" + week,
    season: year,
    week,
    round: 0,
    pair: 0,
    approved: now,
    wait,
    ids,
    votes: {},
    sent: [],
  });
}
export function settle(b: Ballot, now: number, choice?: string) {
  requireFilm(
    b.approved && b.opened && status(b, now) === "Closed",
    "Voting must close first.",
  );
  const totals = scores(b),
    top = totals.filter((t) => t.n === totals[0].n);
  if (top.length > 1 && !choice) return;
  if (choice)
    requireFilm(
      top.length > 1 && top.some((t) => t.id === choice),
      "Pick a tied leader.",
    );
  b.winner = choice || top[0].id;
  b.closed = now;
  b.tieBreak = !!choice;
}
// Weekly winners in chronological order. First seeds get byes to the next power of two.
export function nextRound(s: Vault, year: number) {
  const season = s.ballots.filter((b) => b.season === year);
  const weekly = season.filter((b) => !b.round).sort((a, b) => a.week - b.week);
  if (weekly.length < 2 || weekly.some((b) => !b.winner || !b.announced))
    return;
  let ids = weekly.map((b) => b.winner!);
  while (ids.length > 1) {
    const round = 2 ** Math.ceil(Math.log2(ids.length)),
      byes = round - ids.length;
    const pairs = ids
      .slice(byes, round / 2)
      .map((id, i) => [id, ids[ids.length - 1 - i]]);
    const matches = season
      .filter((b) => b.round === round)
      .sort((a, b) => a.pair - b.pair);
    if (!matches.length) return { round, pairs, byes: ids.slice(0, byes) };
    if (
      matches.length !== pairs.length ||
      matches.some((b) => !b.winner || !b.announced)
    )
      return;
    ids = [...ids.slice(0, byes), ...matches.map((b) => b.winner!)];
  }
}
export function bracket(s: Vault, year: number, approval: string, now: number) {
  const draw = nextRound(s, year);
  requireFilm(
    draw && JSON.stringify(draw) === approval,
    "Review the current matchups before approving.",
  );
  draw.pairs.forEach((ids, i) => {
    requireFilm(
      ids.every((id) =>
        s.clips.some((c) => c.id === id && !c.rejected && c.season === year),
      ),
      "Missing finalist.",
    );
    s.ballots.push({
      id: year + "r" + draw.round + "m" + (i + 1),
      season: year,
      week: -1,
      round: draw.round,
      pair: i + 1,
      approved: now,
      wait: false,
      ids,
      votes: {},
      sent: [],
    });
  });
}
export function publicView(
  s: Vault,
  voter: Voter | undefined,
  owner: boolean,
  now: number,
) {
  const ballots = s.ballots
    .filter((b) => b.approved && (owner || b.opened))
    .map((b) => ({
      id: b.id,
      season: b.season,
      week: b.week,
      round: b.round,
      pair: b.pair,
      ids: b.ids,
      opened: b.opened,
      winner: b.winner,
      tieBreak: b.tieBreak,
      status: status(b, now),
      mine: voter ? b.votes[String(voter.id)] : undefined,
      totals:
        b.winner || (owner && status(b, now) === "Closed")
          ? scores(b)
          : undefined,
      announced: b.announced,
      voteCount: owner ? Object.keys(b.votes).length : undefined,
    }));
  const live = new Set(ballots.flatMap((b) => b.ids));
  const clips = s.clips
    .filter((c) => owner || (!c.rejected && live.has(c.id)))
    .map((c) => ({
      id: c.id,
      team: c.team,
      coach: c.coach,
      title: c.title,
      player: c.player,
      match: c.match,
      season: c.season,
      week: c.week,
      note: owner ? c.note : undefined,
      rejected: c.rejected,
      drafted: owner ? !!c.drafted : undefined,
      eligible: !!voter && voter.team !== c.team && voter.name !== c.coach,
    }));
  return {
    owner,
    clips,
    ballots,
    error: owner ? s.error : undefined,
    voter: voter?.team,
  };
}
