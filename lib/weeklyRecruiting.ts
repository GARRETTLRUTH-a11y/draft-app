import { classLines } from "./classMovement";
import { weekNumber } from "./dynasty";
import type { Center } from "./recruiting";
import type { News } from "./newsroom";

export function recruitingReport(
  news: News,
  center: Center | null | undefined,
  week: number,
) {
  const data =
    center?.fresh &&
    center.season === news.season &&
    center.version === news.version
      ? center
      : null;
  const table = data?.tables
    ?.filter((t) => t.week <= week && t.rows.length)
    .sort((a, b) => b.week - a.week)[0];
  const changes = (table?.allRows ?? table?.rows ?? []).filter(
    (r) => r.change != null,
  );
  const movers: string[] = [];
  for (const direction of [1, -1]) {
    const sorted = changes
      .filter((r) => direction * r.change! > 0)
      .sort((a, b) => direction * (b.change! - a.change!) || a.rank - b.rank);
    for (const r of sorted) {
      if (Math.abs(r.change!) < 5 && r.change !== sorted[0].change) continue;
      movers.push(
        r.name +
          " · #" +
          (r.rank + r.change!) +
          " → #" +
          r.rank +
          " (" +
          (direction > 0 ? "+" : "") +
          r.change +
          ")",
      );
    }
  }
  if (!movers.length)
    movers.push(
      changes.length
        ? "No national rank changes among comparable classes."
        : "Waiting for consecutive weekly class rankings.",
    );
  const seen = new Set<string>();
  const commits = (data?.news ?? [])
    .filter((e) => {
      if (
        e.transfer ||
        !e.destination ||
        !["Flip", "Commitment", "Five-star commitment"].includes(e.kind) ||
        weekNumber(e.period, news.season) !== week
      )
        return false;
      const key = JSON.stringify([e.prospect ?? e.id, e.destination]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort(
      (a, b) =>
        b.stars - a.stars ||
        (a.nationalRank || Infinity) - (b.nationalRank || Infinity) ||
        a.headline.localeCompare(b.headline),
    );
  const sections = [
    {
      name:
        "Top 10 Genesis Recruiting Classes" +
        (table ? " · Week " + table.week + " · National Rank (Change)" : ""),
      lines: table
        ? classLines(table).map((line, i) => i + 1 + ". " + line)
        : ["Waiting for verified class rankings."],
    },
    {
      name: "Big Movers" + (table ? " · Week " + table.week : ""),
      lines: movers,
    },
  ];
  const pending = data
    ? "No verified Genesis high school commitments this week."
    : "Waiting for verified recruiting activity.";
  for (const major of [true, false]) {
    const group = commits.filter((e) => e.stars >= 4 === major);
    if (!group.length && (commits.length || !major)) continue;
    sections.push({
      name:
        (major && group.length
          ? "Four- And Five-Star Hard Commits"
          : major || !commits.some((e) => e.stars >= 4)
            ? "Hard Commits"
            : "Other Hard Commits") +
        " · Week " +
        week,
      lines: group.length
        ? group.map((e) =>
            [
              e.stars ? e.stars + "★" : "",
              e.position,
              e.headline,
              (e.nationalRank ?? 0) > 0 ? "· National #" + e.nationalRank : "",
            ]
              .filter(Boolean)
              .join(" "),
          )
        : [pending],
    });
  }
  return { table, movers, commits, pending, sections };
}
