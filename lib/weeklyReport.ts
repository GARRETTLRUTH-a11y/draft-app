import { gameLine, type Review } from "./dynasty";

export function weeklyReport(review: Review) {
  const { week, queue } = review;
  const rows = review.rows.filter((r) => !r.cpuOnly);
  const ready = rows.filter((r) => r.roomReady).length;
  const additions = rows.filter((r) => r.eligible).length;
  const holds = rows.filter((r) => r.note);
  const waiting = rows.filter(
    (r) => !r.note && !r.roomReady && r.eaReady === false,
  );
  const finals = week.games.filter((g) => g.final).length;
  const line = (s: string) => s.replace(/[\r\n@<>]/g, " ").trim();
  const draft = [
    "**Genesis Dynasty · " + week.year + " · " + line(week.label) + "**",
    ready + additions + " of " + rows.length + " ready across EA and the room",
    waiting.length
      ? "Waiting on " + waiting.map((r) => line(r.team || r.name)).join(", ")
      : "",
    holds.length
      ? holds.length + " coach status checks for the commissioner"
      : "",
    ...week.games.map((g) => "• " + line(gameLine(g))),
  ]
    .filter(Boolean)
    .join("\n");
  return {
    ready,
    additions,
    waiting: waiting.length,
    holds: holds.length,
    finals,
    newLines: queue.length,
    draft,
  };
}
