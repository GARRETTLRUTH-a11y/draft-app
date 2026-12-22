import { classLines } from "./classMovement";
import { leagueOrigin } from "./leagueShare";
import { weekNumber } from "./dynasty";
import {
  weeklyStories,
  plain as safe,
  athlete,
  covered,
} from "./sportsCenterStories";
import { type News, winner, loser } from "./newsroom";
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
const margin = (g: News["games"][number]) => winner(g).score - loser(g).score;
const combined = (g: News["games"][number]) => g.away.score + g.home.score;
const label = (s: News["games"][number]["away"]) =>
  (s.poll ? "No. " + s.poll + " " : "") + safe(s.name);
function honors(d: Division) {
  if (!covered(d)) return [];
  return (["offense", "defense"] as const).flatMap((unit) => {
    const top = d[unit];
    const lead = unit === "offense" ? "Offense" : "Defense";
    if (top.length > 2)
      return [lead + " · " + top.length + " tied. See the full edition."];
    return top.map(
      (p) =>
        lead +
        " · " +
        athlete(p.name) +
        " (" +
        safe(p.school) +
        ")\n" +
        safe(p.line),
    );
  });
}
// The member archive and the commissioner's approval use the same formatter.
// No accounts, Discord tags, coach names or private tickets enter this card.
export function sportsCenterEdition(
  news: News,
  awards?: WeeklyAwards | null,
  center?: Center | null,
  week = news.week - 1,
) {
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
  let left =
    6000 -
    card.title.length -
    card.description.length -
    card.footer.text.length -
    220;
  function add(name: string, lines: string[]) {
    if (!lines.length) return;
    const full = lines.join("\n");
    const value =
      full.length <= 1024
        ? full
        : "See the full edition for all " + lines.length + " entries.";
    if (value.length + name.length > left || card.fields.length >= 25) return;
    left -= value.length + name.length;
    card.fields.push({ name, value });
  }
  add("Commissioner rulings",games.filter(g=>g.disconnect).map(g=>"* "+safe(g.away.name)+" "+g.away.score+"–"+g.home.score+" "+safe(g.home.name)+" · Disconnect. Commissioner-approved final." ));
  const a =
    awards?.season === news.season &&
    awards.week === week &&
    awards.version === news.version &&
    awards.current === news.week &&
    awards.fresh
      ? awards
      : null;
  const lines = news.modelSummaries?.[week];
  if (lines?.length)
    add("📈  Genesis lines · Week " + week, [
      ...lines,
      "[View model report](" +
        leagueOrigin +
        "/markets?view=model&week=" +
        week +
        ")",
    ]);
  const stories = weeklyStories(pvp, a);
  if (stories.headline) add("🎙️  Trash talk of the week", [stories.headline]);
  for (const g of stories.games)
    add((g.upset ? "🚨  " : "🏈  ") + g.score, [g.story]);
  if (stories.disappointment)
    add("📉  Biggest disappointment", [stories.disappointment]);
  if (stories.stat) add("📊  Stat of the week", [stories.stat]);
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
    const table = center.tables?.find((t) => t.week === week);
    if (table)
      add(
        "🎓  Top " +
          table.rows.length +
          " user classes · National rank (weekly change)",
        classLines(table),
      );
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
  return { card, stories };
}
export function sportsCenterCard(
  ...args: Parameters<typeof sportsCenterEdition>
): RecapCard | null {
  return sportsCenterEdition(...args)?.card ?? null;
}
