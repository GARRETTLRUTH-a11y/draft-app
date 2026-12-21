import { leagueOrigin } from "./leagueShare";
import { weekNumber } from "./dynasty";
import { type News, winner, loser, scoreLine } from "./newsroom";
import type { WeeklyAwards, Division } from "./weeklyAwards";
import type { Center } from "./recruiting";

export type RecapCard = {
  title: string;
  url: string;
  color: number;
  description: string;
  fields: { name: string; value: string }[];
  footer: { text: string };
};
const safe = (s: string) =>
  s
    .replace(/[<>@_*~|\r\n\x60\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 185);
const margin = (g: News["games"][number]) => winner(g).score - loser(g).score;
const combined = (g: News["games"][number]) => g.away.score + g.home.score;
const label = (s: News["games"][number]["away"]) =>
  (s.poll ? "No. " + s.poll + " " : "") + safe(s.name);
function honors(d: Division) {
  if (!d.games || d.review || d.waiting || d.covered !== d.games) return [];
  return (["offense", "defense"] as const).flatMap((unit) => {
    const top = d[unit];
    const lead = unit === "offense" ? "Offense" : "Defense";
    if (top.length > 2)
      return [lead + " · " + top.length + " tied. See the full edition."];
    return top.map(
      (p) =>
        lead +
        " · " +
        safe(p.name).replace(/^([A-Z])\.(?=[A-Z])/, "$1. ") +
        " (" +
        safe(p.school) +
        ")\n" +
        safe(p.line),
    );
  });
}
// The member archive and the commissioner's approval use the same formatter.
// No accounts, Discord tags, coach names or private tickets enter this card.
export function sportsCenterCard(
  news: News,
  awards?: WeeklyAwards | null,
  center?: Center | null,
  week = news.week - 1,
): RecapCard | null {
  if (!Number.isInteger(week) || week < 0 || week >= news.week || !news.fresh)
    return null;
  const games = news.games.filter((g) => g.week === week);
  if (!games.length) return null;
  const pvp = games
    .filter((g) => g.pvp)
    .sort((a, b) => margin(a) - margin(b) || combined(b) - combined(a));
  const ranked = games
    .filter((g) => g.upset)
    .sort(
      (a, b) =>
        Number(b.pvp) - Number(a.pvp) || loser(a).poll! - loser(b).poll!,
    );
  const main =
    ranked[0] ?? pvp[0] ?? [...games].sort((a, b) => margin(a) - margin(b))[0];
  const w = winner(main),
    l = loser(main);
  const lead =
    label(w) +
    (main.upset ? " knocked off " : margin(main) <= 3 ? " edged " : " beat ") +
    label(l) +
    ", " +
    w.score +
    "–" +
    l.score +
    ".";
  const close = pvp.filter((g) => margin(g) <= 8).length;
  const high = [...pvp].sort((a, b) => combined(b) - combined(a))[0];
  const story =
    close >= 2
      ? "The league had " + close + " one-score PvP games."
      : high && high !== main && combined(high) >= 70
        ? safe(high.away.name) +
          " and " +
          safe(high.home.name) +
          " combined for " +
          combined(high) +
          " points."
        : "";
  const card: RecapCard = {
    title: "Genesis SportsCenter • Week " + week + " recap",
    url: leagueOrigin + "/sportscenter?week=" + week,
    color: 0xc49e45,
    description: [lead, story].filter(Boolean).join(" "),
    fields: [],
    footer: {
      text:
        news.season +
        "  •  " +
        games.length +
        " confirmed final" +
        (games.length === 1 ? "" : "s") +
        "  •  " +
        pvp.length +
        " PvP  •  " +
        (games.length - pvp.length) +
        " vs CPU",
    },
  };
  let left = 5100;
  function add(name: string, lines: string[]) {
    if (!lines.length) return;
    const full = lines.join("\n");
    const value =
      full.length <= 1024
        ? full
        : "See the full edition for all " + lines.length + " entries.";
    if (value.length + name.length > left) return;
    left -= value.length + name.length;
    card.fields.push({ name, value });
  }
  add(
    "🏈  PvP finals",
    pvp.map((g) => safe(scoreLine(g)) + (g.upset ? "  ↑ Upset" : "")),
  );
  const a =
    awards?.season === news.season &&
    awards.week === week &&
    awards.version === news.version &&
    awards.current === news.week &&
    awards.fresh
      ? awards
      : null;
  if (a) {
    const best = honors(a.pvp);
    if (
      best.length &&
      a.pvp.offense.length === 1 &&
      a.pvp.defense.length === 1 &&
      a.pvp.offense[0].school === a.pvp.defense[0].school
    ) {
      card.description =
        lead + " " + safe(a.pvp.offense[0].school) + " swept both PvP awards.";
    }
    add("🏆  PvP players of the week", best);
    add("🎮  Players of the week vs CPU", honors(a.cpu));
    const beat = a.extras.find((e) => e.title === "Bad beat");
    if (beat)
      add("🎯  Bad beat", [
        safe(beat.name) +
          (beat.detail.startsWith("Missed the spread by 0.5 ·")
            ? " missed the cover by half a point."
            : " · " + safe(beat.detail)),
      ]);
  }
  if (
    center?.fresh &&
    center.season === news.season &&
    center.version === news.version
  ) {
    const moves = center.news
      .filter(
        (e) => weekNumber(e.period, center.season) === week && e.destination,
      )
      .sort(
        (a, b) =>
          b.stars - a.stars ||
          (a.nationalRank || 9999) - (b.nationalRank || 9999),
      );
    add(
      "✍️  Recruiting",
      moves
        .slice(0, 3)
        .map((e) =>
          [
            e.stars ? e.stars + "★" : "",
            e.position ? safe(e.position) : "",
            safe(e.headline),
          ]
            .filter(Boolean)
            .join(" "),
        ),
    );
  }
  return card;
}
