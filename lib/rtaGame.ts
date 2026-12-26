import { cpuAt } from "./autopilot";
import { teamKey } from "./dynasty";
import { thisWeek, plays } from "./playerWeek";
import { scored } from "./modelReport";
import type { SeasonData } from "./season";
import type { WeeklyBundle } from "./memberWeek";

export type Slate = Pick<WeeklyBundle, "year" | "stage" | "byes" | "games"> & {
  nextPvp?: { away: string; home: string }[];
  at: number;
};

export function activeSlate(
  room: SeasonData,
  slate: Slate | undefined,
  now: number,
) {
  return slate &&
    slate.year === room.seasonYear &&
    slate.stage === room.currentWeek &&
    now - slate.at <= 3600000 &&
    slate.at <= now + 60000
    ? slate
    : undefined;
}
export function nextGames(room: SeasonData, slate?: Slate) {
  const games = activeSlate(room, slate, Date.now())?.nextPvp ?? [];
  return games.filter((game) =>
    [game.home, game.away].every(
      (team) =>
        !cpuAt(room, team, room.currentWeek + 1) &&
        room.players.filter((p) => teamKey(p.team) === teamKey(team)).length ===
          1 &&
        games.filter((g) => plays(team, g.away, g.home)).length === 1,
    ),
  );
}
export function waitingGame(
  room: SeasonData,
  team?: string,
  slate?: Slate,
  now = Date.now(),
  limit = 48,
) {
  const unknown = "❔ Unverified";
  if (!team) return unknown;
  const fresh = activeSlate(room, slate, now);
  const games = fresh?.games.filter((g) => plays(team, g.away, g.home)) ?? [];
  const lines = (room.genesisPicks?.matchups ?? []).filter(
    (m) => thisWeek(room, m) && plays(team, m.awayTeam, m.homeTeam),
  );
  const bye = fresh?.byes.some((t) => teamKey(t) === teamKey(team));
  if (
    games.length > 1 ||
    lines.length > 1 ||
    (bye && (games.length || lines.length))
  )
    return unknown;
  const g = games[0],
    m = lines[0];
  if (
    g &&
    m &&
    ![g.away, g.home].every((t) => plays(t, m.awayTeam, m.homeTeam))
  )
    return unknown;
  if (bye) return "🗓️ Bye · RTA Only";
  if (m) {
    if (m.voidReason === "force_win") return "⛔️ Force Win/Loss";
    if (m.voidReason === "auto_sim") return "✳️ Fair Sim";
    if (m.status === "voided") return "Voided";
    if (scored(m)) return "✅ Final · RTA Only";
    if (m.ruling?.kind === "replay") return "Replay Pending";
    if (m.ruling?.kind === "reported" || m.watch?.review) return "Needs Review";
    if (m.watch?.delayed) return "Delayed";
    if (m.watch?.candidate) return "Checking Final";
  }
  if (g?.final) return "✅ Final · RTA Only";
  const away = g?.away ?? m?.awayTeam,
    home = g?.home ?? m?.homeTeam;
  if (!away || !home) return unknown;
  const visiting = teamKey(team) === teamKey(away);
  const opponent = (visiting ? home : away)
    .replace(/[\r\n<>@*_~|`\\]/g, " ")
    .trim();
  const matchup =
    (visiting && !m?.neutral ? " at " : " vs ") +
    (opponent.length > limit ? opponent.slice(0, limit - 1) + "…" : opponent);
  const stream = m?.watch?.stream;
  if (stream?.url && now >= stream.at && now - stream.at < 3 * 3600000)
    return "▶️ Playing" + matchup;
  const when = Date.parse(m?.scheduledKickoffAt ?? "");
  const pvp =
    (m
      ? !m.cpuOnly
      : room.players.some((p) => teamKey(p.team) === teamKey(opponent))) &&
    !cpuAt(room, opponent, room.currentWeek);
  const kickoff =
    pvp && Number.isFinite(when)
      ? " · <t:" + Math.floor(when / 1000) + ":f>"
      : pvp
        ? " · TBD"
        : "";
  if (m?.status === "locked") return "❔ Check Game" + matchup + kickoff;
  return (
    (limit <= 16 ? "⏳" : "⏳ Needs to Play") +
    (pvp ? matchup + kickoff : " vs CPU")
  );
}
