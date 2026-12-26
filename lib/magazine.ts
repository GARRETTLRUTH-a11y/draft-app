import type { News } from "./newsroom";
import { winner, loser, scoreLine } from "./newsroom";
import type { WeeklyAwards } from "./weeklyAwards";
import type { Center } from "./recruiting";
import type { RecapCard } from "./sportsCenterCard";
import type { SeasonData } from "./season";
import { plain } from "./sportsCenterStories";
import { weeklyTiers } from "./weeklyTiers";
import { recruitingReport } from "./weeklyRecruiting";
import { pages } from "./weeklyText";
import { editionFooter, sealEdition } from "./editionSeal";
import { teamKey } from "./dynasty";
import { leagueOrigin } from "./leagueShare";
export type Art = { title: string; label: string; rows: string[] };
export type Issue = { posts: string[]; art: Record<number, Art> };
const move = (n: number | null) =>
  n === null
    ? "NEW"
    : n > 0
      ? "🟢 +" + n
      : n < 0
        ? "🔴 −" + Math.abs(n)
        : "⚪ —";
const div = "━━━━━━━━━━━━━━━━━━━━";
const section = (name: string) => div + "\n## " + name;
type Game = News["games"][number];
const margin = (g: Game) => winner(g).score - loser(g).score;
function badge(g: Game, ot: boolean, feature: boolean, heavy: boolean) {
  if (g.disconnect) return "📋 RULING";
  if (ot) return "⏱️ OVERTIME";
  if (g.upset) return "🚨 UPSET ALERT";
  if (heavy && margin(g) <= 7) return "⚠️ SURVIVED";
  if (feature) return "🔥 GAME OF THE WEEK";
  if (margin(g) >= 28) return "💥 BLOWOUT";
  if (margin(g) <= 3) return "🥶 HEARTBREAKER";
  if (g.home.score + g.away.score >= 80) return "🎆 SHOOTOUT";
  if (g.home.score + g.away.score <= 35) return "🛡️ DEFENSIVE BATTLE";
  if (loser(g).poll) return "👑 STATEMENT WIN";
  return "🏈 FINAL";
}
export function magazine(
  news: News,
  room: SeasonData,
  center: Center | null | undefined,
  awards: WeeklyAwards | null | undefined,
  card: RecapCard | null,
  tag: (s: string, prior?: boolean) => string,
  icons: Record<string, string>,
  film = "",
): Issue {
  const { week, season } = news,
    prior = week - 1;
  const posts: string[] = [],
    art: Issue["art"] = {};
  const edition = "WEEK " + week + "   /   " + season;
  function add(
    title: string,
    blocks: string[],
    graphic?: string,
    rows: string[] = [],
    label = edition,
  ) {
    if (graphic && rows.length)
      art[posts.length] = { title: graphic, label, rows };
    // Discord renders attachments after the complete message. Keep the
    // ranking graphic with the introduction, before any tier entries.
    if (graphic === "POWER 10" && rows.length) {
      posts.push(
        ...pages(title, blocks.slice(0, 1)),
        ...pages("", blocks.slice(1)),
      );
    } else posts.push(...pages(title, blocks));
  }
  const logo = (text: string, old = false) => {
    let s = tag(text, old);
    for (const [school, icon] of Object.entries(icons).sort(
      (a, b) => b[0].length - a[0].length,
    )) {
      const role = tag(school, old);
      if (role.startsWith("<@&")) s = s.replaceAll(role, icon + " " + role);
    }
    return s;
  };
  const a =
    card &&
    awards?.fresh &&
    awards.version === news.version &&
    awards.week === prior &&
    awards.season === season
      ? awards
      : null;
  const rec = recruitingReport(news, center, card ? prior : week);
  const teams = weeklyTiers(news).length ? (news.opening ?? []) : [];
  const games = card ? news.games.filter((g) => g.week === prior) : [];
  const pvp = games.filter((g) => g.pvp).sort((a, b) => margin(a) - margin(b));
  const cpu = games
    .filter((g) => !g.pvp)
    .sort(
      (a, b) =>
        Number(b.upset) - Number(a.upset) ||
        Number(margin(b) <= 8) - Number(margin(a) <= 8) ||
        Number(!!(b.home.poll || b.away.poll)) -
          Number(!!(a.home.poll || a.away.poll)) ||
        margin(a) - margin(b),
    );
  const line = (g: Game) =>
    room.genesisPicks?.matchups.find(
      (m) =>
        m.seasonYear === season &&
        m.seasonWeek === week &&
        m.status !== "voided" &&
        [m.awayTeam, m.homeTeam].every((n) =>
          [g.home.name, g.away.name]
            .map((x) => teamKey(x))
            .includes(teamKey(n)),
        ),
    );
  const featured = pvp.find((g) => line(g)?.isGameOfWeek) ?? pvp[0];
  const lead = [...(a?.extras ?? [])]
    .filter((e) => e.title !== "Closest PvP")
    .map(
      (e) =>
        "**" +
        plain(e.title) +
        "** · " +
        tag(
          plain(
            e.detail.includes(e.name) ? e.detail : e.name + " · " + e.detail,
          ),
          true,
        ),
    );
  const top = teams[0];
  const climb = teams
    .filter((t) => t.last && t.last > t.rank)
    .sort((a, b) => b.last! - b.rank - (a.last! - a.rank))[0];
  if (climb)
    lead.splice(
      1,
      0,
      "**Biggest climb** · " +
        tag(climb.name) +
        " up " +
        (climb.last! - climb.rank) +
        " to #" +
        climb.rank,
    );
  if (top)
    lead.unshift(
      "**No. 1** · " + tag(top.name) + " (" + top.wins + "–" + top.losses + ")",
    );
  if (rec.commits[0])
    lead.push(
      "**Recruiting** · " +
        rec.commits[0].stars +
        "★ " +
        plain(rec.commits[0].headline),
    );
  const cover = [
    "## 📰 Top Headlines\n" +
      (lead.slice(0, 5).join("\n") || "The new week is open."),
    "**Jump to**",
  ];
  add("# Week " + week + " preview · " + season, cover, "GENESIS WEEKLY", [
    top ? "No. 1   /   " + top.name : "Season " + season,
    games.length +
      " finals    /    " +
      pvp.length +
      " PvP    /    " +
      rec.commits.length +
      " commitments",
  ]);
  const tiers = weeklyTiers(news);
  const rank = tiers.map((t) => {
    const [title, sub] = t.name.split("\n");
    if (/Biggest/.test(title))
      return (
        "### " +
        title +
        "\n" +
        t.body
          .split("\n")
          .map((l) =>
            l.replace(
              /^(.+) · #(\d+) → #(\d+)$/,
              (_, n, x, y) =>
                move(+x - +y) + "  " + tag(n) + "  (#" + x + " → #" + y + ")",
            ),
          )
          .join("\n")
      );
    const head =
      (sub ? "## " + title + "\n" : "") +
      "### " +
      logo(
        (sub || title).replace(
          / · (⬆️|⬇️) (\d+) from #\d+/,
          (_, arrow, num) => "  " + move(arrow === "⬆️" ? +num : -num),
        ),
      );
    return (
      head +
      "\n" +
      t.body
        .replace(
          /Week (\d+) · (.*?)   →   Week (\d+) · /,
          "**Last week** · $2\n**This week** · ",
        )
        .replace(/CPU control/g, "Autopilot")
    );
  });
  add(
    section("📊 Power Rankings"),
    [
      "Through Week " + prior + " · National ranks reflect the current poll.",
      ...rank,
      ...(!rank.length ? ["Rankings pending verification."] : []),
      film,
    ],
    "POWER 10",
    teams
      .slice(0, 10)
      .map(
        (t) =>
          "#" + t.rank + "    " + t.name + "    " + t.wins + "–" + t.losses,
      ),
  );
  const stats = (g: Game) =>
    g.disconnect
      ? undefined
      : a?.gameStars?.find(
          (s) => s.away === g.away.key && s.home === g.home.key,
        )?.stats;
  if (card) {
    const recapLabel = "WEEK " + prior + "   /   FINALS";
    const fields = card.fields;
    const field = (re: RegExp) =>
      fields
        .filter((f) => re.test(f.name))
        .map((f) => "### " + f.name + "\n" + f.value);
    add(
      "# " + card.title,
      [
        card.description + "\n" + card.footer.text,
        ...field(/Commissioner rulings|Trash talk/i),
      ],
      "FINAL SCORES",
      [...pvp, ...cpu].map(scoreLine),
      recapLabel,
    );
    for (const group of [pvp, cpu]) {
      if (!group.length) continue;
      const blocks = group.map((g, index) => {
        const s = stats(g),
          m = line(g);
        const f = fields.find((f) => f.name.includes(scoreLine(g) + " · "));
        if (!f) throw Error("Missing recap");
        const body = f.value.split("\n"),
          stars = body.filter((x) => x.startsWith("⭐")),
          next = body.filter((x) => /^Week \d+ · /.test(x));
        const numbers = [
          s?.half && "Half  " + s.half.join("–"),
          s?.yards && "Yards  " + s.yards.join("–"),
          s?.turnovers && "Turnovers  " + s.turnovers.join("–"),
        ].filter(Boolean);
        const label = badge(
          g,
          !!s?.ot,
          g === featured,
          !!m &&
            m.spread >= 10 &&
            teamKey(m.favorite ?? "") === teamKey(winner(g).name),
        );
        return [
          group === pvp && index > 0 ? div + "\n" : "",
          "### " + logo(scoreLine(g), true),
          "**" + label + "**",
          body
            .filter((x) => !stars.includes(x) && !next.includes(x))
            .join("\n"),
          numbers.length
            ? "\n**By the Numbers** · " +
              plain(g.away.name) +
              " / " +
              plain(g.home.name) +
              "\n" +
              numbers.join("   •   ")
            : "",
          stars.length
            ? "\n**Players of the Game**\n" +
              stars
                .map((x) =>
                  x
                    .replace(
                      /\(([^()]+)\) · /,
                      (_, n) => "(" + tag(n, true) + ")\n",
                    )
                    .replaceAll(" · ", "  •  "),
                )
                .join("\n")
            : "",
          next.length
            ? "\n**Looking Ahead**\n" +
              next.map((x) => x.replace(/^Week \d+ · /, "")).join("\n")
            : "",
        ]
          .filter(Boolean)
          .join("\n");
      });
      add(section(group === pvp ? "🤝 PvP Recaps" : "🎮 CPU Recaps"), blocks);
    }
    const honors = fields.filter((f) => /players of the week/i.test(f.name));
    const misc = field(/Biggest disappointment|Stat of the week/i);
    const extra = (a?.extras ?? [])
      .filter((e) => e.title !== "Bad beat")
      .map(
        (e) =>
          "**" +
          e.title +
          "** · " +
          tag(plain(e.name), true) +
          "\n" +
          plain(e.detail),
      );
    const eligible = games.flatMap((g) =>
      [g.away, g.home]
        .filter((t) => t.player && !t.auto && !g.disconnect)
        .map((t) => ({ t, g, opp: t === g.home ? g.away : g.home })),
    );
    const best = eligible.sort((x, y) => x.opp.score - y.opp.score)[0];
    if (best)
      extra.push(
        "**Fewest points allowed** · " +
          tag(best.t.name, true) +
          " held " +
          plain(best.opp.name) +
          " to " +
          best.opp.score +
          ".",
      );
    const escape = eligible
      .filter((x) => x.t.score > x.opp.score)
      .sort((x, y) => margin(x.g) - margin(y.g))[0];
    if (escape)
      extra.push(
        "**Narrowest escape** · " +
          tag(escape.t.name, true) +
          " by " +
          margin(escape.g),
      );
    const giveaways = eligible
      .map((x) => ({
        name: x.t.name,
        n: stats(x.g)?.turnovers?.[x.t === x.g.away ? 0 : 1] ?? 0,
      }))
      .sort((a, b) => b.n - a.n)[0];
    if (giveaways?.n)
      extra.push(
        "**Most giveaways** · " +
          tag(giveaways.name, true) +
          " · " +
          giveaways.n,
      );
    const performances = (a?.gameStars ?? [])
      .flatMap((s) => s.leaders ?? [])
      .map((x) => JSON.parse(x) as [string, string, Record<string, number>]);
    for (const [key, title] of [
      ["rushYards", "Rushing leader"],
      ["receivingYards", "Receiving leader"],
      ["passYards", "Passing leader"],
      ["rating", "Passing efficiency · 15+ attempts"],
    ]) {
      const first = performances.sort(
        (x, y) => (y[2][key] || 0) - (x[2][key] || 0),
      )[0];
      if (first?.[2][key])
        extra.push(
          "**" +
            title +
            "** · " +
            plain(first[0]).replace(/^([A-Z])\.(?=[A-Z])/, "$1. ") +
            " (" +
            tag(first[1], true) +
            ") · " +
            first[2][key] +
            (key === "rating" ? " rating" : " yards"),
        );
    }
    add(
      section("🏆 Players of the Week"),
      [
        ...honors.map(
          (f) =>
            "### " +
            f.name +
            "\n" +
            f.value.replace(
              /\(([^()]+)\)/g,
              (_, n) => "(" + tag(n, true) + ")",
            ),
        ),
        ...(!honors.length ? ["Awaiting verified player awards."] : []),
        "### 🏅 Weekly Superlatives\nBased on available verified games. Tied marks show one representative.",
        ...extra,
        ...misc,
      ],
      "WEEKLY HONORS",
      honors.flatMap((f) =>
        f.value
          .split("\n")
          .filter((l) => /^(Offense|Defense)/.test(l))
          .map((l) => (f.name.includes("PvP") ? "PvP   " : "CPU   ") + l),
      ),
      recapLabel,
    );
    const book = fields
      .filter((f) => /Genesis lines|Bad beat/i.test(f.name))
      .map(
        (f) =>
          "### " +
          f.name +
          "\n" +
          (/Bad beat/i.test(f.name) ? tag(f.value, true) : f.value),
      );
    if (book.length) add(section("💰 Sportsbook"), book);
  }
  const classes = rec.table?.rows ?? [];
  const classRows = classes.map(
    (r, i) => ["🥇", "🥈", "🥉"][i] || "#" + (i + 1),
  );
  add(
    section("💎 Recruiting Report"),
    [
      "### Top 10 Classes · National Rank" +
        (rec.table ? " · Week " + rec.table.week : "") +
        "\n" +
        (classes
          .map(
            (r, i) =>
              classRows[i] +
              "  " +
              logo(r.name) +
              "  **#" +
              r.rank +
              "**  " +
              move(r.change) +
              (r.mix?.every((n) => Number.isInteger(n))
                ? "\n🟣 5★ " +
                  r.mix[0] +
                  "   🟡 4★ " +
                  r.mix[1] +
                  "   🟢 3★ " +
                  r.mix[2]
                : ""),
          )
          .join("\n") || rec.sections[0].lines.join("\n")),
      "### Biggest Class Movers\n" +
        rec.movers
          .map((l) =>
            tag(
              l.replace(
                /^(.+) · (#\d+ → #\d+) \(([+-]?\d+)\)$/,
                (_, name, ranks, delta) =>
                  move(+delta) + "  " + name + "  " + ranks,
              ),
            ),
          )
          .join("\n"),
    ],
    "RECRUITING 10",
    classes.map((r, i) => i + 1 + "    " + r.name + "    NAT  #" + r.rank),
  );
  const groups = new Map<string, string[]>();
  for (const c of rec.commits) {
    const school = c.destination!;
    const rows = groups.get(school) ?? [];
    rows.push(
      (c.stars === 5
        ? "🟣"
        : c.stars === 4
          ? "🟡"
          : c.stars === 3
            ? "🟢"
            : "⚪") +
        " **" +
        c.stars +
        "★** " +
        plain(c.position ?? "") +
        " " +
        plain(c.headline.split(/ commits to | flips from /)[0]) +
        (c.kind === "Flip"
          ? " · from " +
            tag(
              plain(
                c.headline.split(" flips from ")[1]?.split(" to ")[0] ?? "",
              ),
            )
          : "") +
        (c.nationalRank ? " · National #" + c.nationalRank : ""),
    );
    groups.set(school, rows);
  }
  add(
    section("✍️ Hard Commits · Week " + (card ? prior : week)),
    groups.size
      ? [...groups].map(
          ([school, rows]) => "### " + logo(school) + "\n" + rows.join("\n"),
        )
      : [rec.pending],
  );
  const slate = new Map(teams.map((t) => [teamKey(t.name), t]));
  const watch = news.fixtures
    .filter((f) => f.week === week)
    .flatMap((f) => {
      const x = slate.get(teamKey(f.awayName)),
        y = slate.get(teamKey(f.homeName));
      if (!x || !y || x.auto || y.auto) return [];
      const m = room.genesisPicks?.matchups.find(
        (m) =>
          m.seasonYear === season &&
          m.seasonWeek === week + 1 &&
          m.status !== "voided" &&
          teamKey(m.awayTeam) === teamKey(x.name) &&
          teamKey(m.homeTeam) === teamKey(y.name),
      );
      const conf = (n: string) =>
        news.rankings.find((t) => t.name === n)?.conference;
      const when = Date.parse(m?.scheduledKickoffAt ?? "");
      const matchup = x.name + (m?.neutral ? " vs. " : " at ") + y.name;
      const note =
        conf(x.name) && conf(x.name) === conf(y.name)
          ? "Conference matchup. "
          : "";
      const why =
        !x.losses && !y.losses
          ? "Only one can stay unbeaten."
          : !x.losses || !y.losses
            ? (x.losses ? y.name : x.name) +
              " puts an unbeaten record on the line."
            : "A win gives " +
              x.name +
              " a " +
              (x.wins + 1) +
              "–" +
              x.losses +
              " record. A loss drops " +
              y.name +
              " to " +
              y.wins +
              "–" +
              (y.losses + 1) +
              ".";
      return [
        {
          matchup,
          rank: x.rank + y.rank - (m?.isGameOfWeek ? 100 : 0),
          text:
            "### " +
            logo(matchup) +
            "\n" +
            [
              Number.isFinite(when)
                ? "<t:" + Math.floor(when / 1000) + ":f>"
                : "Kickoff TBD",
              m?.displayLine && plain(m.displayLine),
            ]
              .filter(Boolean)
              .join(" · ") +
            "\n" +
            note +
            why +
            " Genesis ranks them #" +
            x.rank +
            " and #" +
            y.rank +
            ".",
        },
      ];
    })
    .sort((x, y) => x.rank - y.rank)
    .slice(0, 3);
  if (watch.length)
    add(
      section("👀 Games to Watch · Week " + week + " · Opening Matchups"),
      watch.map((w) => w.text),
      "GAME OF THE WEEK",
      [watch[0].matchup, "Genesis  /  Week " + week],
    );
  add(section("🔗 League Links"), [
    "[Game Day](<" +
      leagueOrigin +
      "/gameday>) · [Genesis SportsCenter](<" +
      leagueOrigin +
      "/sportscenter>) · [Awards](<" +
      leagueOrigin +
      "/awards>) · [Recruiting](<" +
      leagueOrigin +
      "/recruiting#updates>) · [Stat Leaders](<" +
      leagueOrigin +
      "/stats>) · [Rankings](<" +
      leagueOrigin +
      "/newsroom>)",
    ...(card ? [editionFooter(card.url)] : [div]),
  ]);
  return { posts: card ? sealEdition(posts) : posts, art };
}
