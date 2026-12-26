import { teamKey } from "./dynasty";
import { thisWeek, plays } from "./playerWeek";
import { scored } from "./modelReport";
import type { SeasonData } from "./season";
import type { WeeklyBundle } from "./memberWeek";

export type Slate = Pick<WeeklyBundle, "year" | "stage" | "byes" | "games"> & {
  at: number;
};

export function waitingGame(
  room: SeasonData,
  team?: string,
  slate?: Slate,
  now = Date.now(),
) {
  const unknown = "❔ Unverified";
  if (!team) return unknown;
  const fresh =
    slate &&
    slate.year === room.seasonYear &&
    slate.stage === room.currentWeek &&
    now - slate.at <= 3600000 &&
    slate.at <= now + 60000
      ? slate
      : undefined;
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
  const stream = m?.watch?.stream;
  if (stream?.url && now >= stream.at && now - stream.at < 3 * 3600000)
    return "▶️ Playing";
  if (m?.status === "locked") return "❔ Check Game";
  return g || m?.status === "open" ? "⏳ Needs to Play" : unknown;
}
