import { queue, resultCard } from "./discordOutbox";
import { teamKey } from "./dynasty";
import { settleGenesisMatchupByScore } from "./genesisPicks";
import { sameMatch, type Patch } from "./roomPreview";
import type { SeasonData } from "./season";
import type { Book } from "./sportsbook";

// A grade is a single saved final, never an incremental balance adjustment.
// Replaying a schedule or rendering the same final cannot pay a ticket twice.
export function gradePreview(
  room: SeasonData,
  patch: Patch,
  book: Book,
  now = Date.now(),
) {
  if (
    !book.fresh ||
    book.season !== room.seasonYear ||
    patch.season !== book.season ||
    !book.syncedAt ||
    !(Math.abs(now - Date.parse(book.syncedAt)) <= 86400000)
  )
    return patch;
  let next = patch;
  for (const m of room.genesisPicks?.matchups ?? []) {
    if (
      m.status === "voided" ||
      (m.status === "settled" && m.gradedBy !== "dynasty") ||
      m.seasonYear !== book.season
    )
      continue;
    const games = book.events.filter((g) =>
      sameMatch(m, book.season, g.week + 1, g.away.name, g.home.name),
    );
    const g = games[0];
    if (
      games.length !== 1 ||
      g.status !== "final" ||
      !g.score ||
      g.score.away === g.score.home ||
      ![g.score.away, g.score.home].every(
        (n) => Number.isInteger(n) && n >= 0 && n <= 255,
      )
    )
      continue;
    const order = teamKey(m.awayTeam) === teamKey(g.away.name);
    const away = order ? g.score.away : g.score.home;
    const home = order ? g.score.home : g.score.away;
    if (
      m.status === "settled" &&
      m.finalAwayScore === away &&
      m.finalHomeScore === home
    )
      continue;
    const result = settleGenesisMatchupByScore(
      room,
      m.id,
      away,
      home,
      book.syncedAt,
    );
    if ("error" in result) continue;
    if (next === patch) next = { ...patch, version: patch.version + 1 };
    queue(
      next,
      resultCard(
        result.matchup,
        new Date(now).toISOString(),
        m.status === "settled",
      ),
    );
    next.games = [
      ...next.games.filter((x) => x.id !== m.id),
      { ...result.matchup, gradedBy: "dynasty" },
    ];
  }
  return next;
}
