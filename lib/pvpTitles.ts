import { archiveReport } from "./pvpArchive";
import { cpuMatch } from "./autopilot";
import { scored } from "./modelReport";
import { thisWeek } from "./playerWeek";
import type { GenesisPickMatchup as Game, SeasonData } from "./season";

export type Plan = NonNullable<Game["threadPlan"]>;
export function marker(g: Game) {
  if (scored(g)) return "final";
  if (g.voidReason === "force_win" || g.ruling?.kind === "force")
    return "force";
  if (g.voidReason === "auto_sim") return "sim";
  if (g.status === "voided" || g.status === "settled") return "normal";
  if (g.threadPlan === "force" || g.threadPlan === "sim") return g.threadPlan;
  if (g.watch?.delayed) return "normal";
  if (g.watch?.stream?.url) return "live";
  return Date.parse(g.scheduledKickoffAt || "") > Date.now()
    ? "scheduled"
    : "normal";
}
const prefixes = {
  normal: "",
  scheduled: "🗓️ ",
  final: "✅ ",
  live: "▶️ ",
  force: "⛔️ ",
  sim: "✳️ ",
};
export function markedTitle(g: Game, original: string, highlight = false) {
  const prefix =
    original.match(
      /^(?:(?:[✅▶⛔✳🎥🗓]\uFE0F? |\* (?:Force Win|Sim) · ))+/u,
    )?.[0] ?? "";
  const base = original.slice(prefix.length);
  const camera = highlight || prefix.includes("🎥") ? "🎥 " : "";
  const name = prefixes[marker(g)] + camera + base;
  return name
    .slice(0, 100)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trimEnd();
}
export function titleGames(room: SeasonData) {
  const all = room.genesisPicks?.matchups ?? [];
  return all.filter(
    (g) =>
      thisWeek(room, g) &&
      !g.cpuOnly &&
      !cpuMatch(room, g) &&
      !!g.threadId &&
      !!g.awayTeam &&
      !!g.homeTeam &&
      all.filter((x) => x.id === g.id || x.threadId === g.threadId).length ===
        1,
  );
}
export function titleBoard(room: SeasonData, version: string) {
  return {
    archive: archiveReport(room),
    year: room.seasonYear,
    week: room.periodLabel?.trim() || "Week " + (room.currentWeek - 1),
    version,
    games: titleGames(room).map((g) => ({
      id: g.id,
      away: g.awayTeam,
      home: g.homeTeam,
      status: g.status,
      marker: marker(g),
      plan: g.threadPlan ?? "normal",
      editable: g.status === "open" || g.status === "locked",
      title: markedTitle(g, g.threadName || g.awayTeam + " at " + g.homeTeam),
      score: scored(g) ? g.finalAwayScore + "–" + g.finalHomeScore : null,
    })),
  };
}
export type TitleBoard = ReturnType<typeof titleBoard>;
export function setPlan(room: SeasonData, id: unknown, plan: unknown) {
  const game = titleGames(room).find((g) => g.id === id);
  if (
    !game ||
    !["open", "locked"].includes(game.status) ||
    !(plan === "normal" || plan === "sim" || plan === "force")
  )
    return null;
  const next: Game = { ...game, threadPlan: plan };
  return {
    ...room,
    genesisPicks: {
      ...room.genesisPicks!,
      matchups: room.genesisPicks!.matchups.map((g) => (g === game ? next : g)),
    },
  };
}
