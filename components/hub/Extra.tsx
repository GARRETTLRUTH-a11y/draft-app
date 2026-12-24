"use client";
import { Planning } from "./Planning";
import { ClassLeaders } from "@/components/ClassLeaders";
import { Score, Scores, SchoolName, ScheduleKey } from "@/components/School";
import { RecruitStars, RecruitingText } from "@/components/RecruitStars";
import { RecapPreview } from "./RecapPreview";
import { useState } from "react";
import Link from "next/link";
import { useCommissionerFeed } from "./useCommissionerFeed";
import type { Programs, Profiles, Issue, Athlete } from "@/lib/programs";
import { allGenesis } from "@/lib/programRanks";
import type { GameDay } from "@/lib/gameDay";
import { playerMetrics } from "@/lib/leagueStats";
const labels = {
  gameday: "Game day",
  sportscenter: "SportsCenter",
  programs: "Programs",
  coaches: "Coaching résumés",
};
type Kind = keyof typeof labels;
const school = (name: string) => "/teams?school=" + encodeURIComponent(name);
const param = (key: string) => new URLSearchParams(location.search).get(key);
const num = (n?: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const signed = (n?: number | null) =>
  n == null ? "—" : (n > 0 ? "+" : "") + num(n);
const statLabel = (s: string) =>
  (playerMetrics as Record<string, string>)[s] || s;
function Hero({
  title,
  tag,
  children,
}: {
  title: string;
  tag: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="gx-hero">
      <div className="gh-kicker">
        <i />
        {tag}
      </div>
      <h1>{title}</h1>
      {children}
    </header>
  );
}
export function Extra({ kind, week }: { kind: Kind; week?: number }) {
  const endpoint =
    week !== undefined && (kind === "gameday" || kind === "sportscenter")
      ? (`/api/genesis/${kind}?week=${week}` as const)
      : (`/api/genesis/${kind}` as const);
  const {
    result: d,
    login,
    busy,
    error,
    refresh,
  } = useCommissionerFeed<Programs | Profiles | Issue | GameDay>(endpoint);
  if (!d)
    return (
      <section className="gw-setup">
        <h1>{labels[kind]}</h1>
        {login ? (
          <Link
            className="gh-btn"
            href={{
              pathname: "/login",
              query: { redirect: location.pathname + location.search },
            }}
          >
            League sign-in →
          </Link>
        ) : error ? (
          <>
            <p role="alert">{error}</p>
            <button className="gh-btn" onClick={refresh}>
              Retry
            </button>
          </>
        ) : (
          <p role="status">Checking Dynasty…</p>
        )}
      </section>
    );
  return (
    <>
      <div className="gx-bar">
        {"current" in d ? (
          <select
            aria-label="Select week"
            value={d.week}
            onChange={(e) =>
              location.assign("/" + kind + "?week=" + e.target.value)
            }
          >
            {Array.from({ length: d.current + 1 }, (_, i) => d.current - i).map(
              (n) => (
                <option value={n} key={n}>
                  {d.season} · Week {n}
                  {n === d.current ? " · Current" : ""}
                </option>
              ),
            )}
          </select>
        ) : (
          <small>Genesis Dynasty · {labels[kind]}</small>
        )}
        <button disabled={busy} onClick={refresh}>
          {busy ? "Syncing…" : "Refresh ↻"}
        </button>
      </div>
      {Array.isArray(d) ? (
        <Coaches data={d} />
      ) : "schools" in d ? (
        <Roster data={d} />
      ) : "lead" in d ? (
        <Paper d={d} />
      ) : (
        <Day d={d} />
      )}
    </>
  );
}
function Day({ d }: { d: GameDay }) {
  const initial = param("school"),
    [name, setName] = useState(
      d.scouts.find((s) => s.name === initial)?.name ??
        d.games[0]?.away ??
        d.scouts[0].name,
    );
  const mine = d.games.find((g) => [g.away, g.home].includes(name));
  const first = mine?.away === name ? mine.home : mine?.away;
  const [opponent, setOpponent] = useState(
    first || d.scouts.find((s) => s.name !== name)?.name,
  );
  const select = (v: string) => {
    setName(v);
    const game = d.games.find((g) => [g.away, g.home].includes(v));
    setOpponent(
      game
        ? game.away === v
          ? game.home
          : game.away
        : d.scouts.find((s) => s.name !== v)?.name,
    );
  };
  const a = d.scouts.find((t) => t.name === name)!,
    b = d.scouts.find((t) => t.name === opponent)!;
  const rows = [
    ["Record", a.record, b.record],
    ["Overall", a.overall, b.overall],
    ["Offense", a.offense, b.offense],
    ["Defense", a.defense, b.defense],
    ["PPG rank", a.pointsRank, b.pointsRank],
    ["Scoring defense rank", a.defenseRank, b.defenseRank],
    [
      "Pass share",
      a.share == null ? null : a.share + "%",
      b.share == null ? null : b.share + "%",
    ],
    ...[
      ["Points per game", "OffPointsPerGame"],
      ["Points allowed", "DefPointsPerGame"],
      ["Pass yards / game", "OffPassYardsPerGame"],
      ["Rush yards / game", "OffRushYardsPerGame"],
      ["Yards allowed / game", "DefYardsPerGame"],
      ["Turnover margin", "TurnoverDiff"],
      ["Sacks", "DefSacks"],
      ["Sacks allowed", "OffSacksAllowed"],
    ].map(([k, v]) => [k, num(a.values[v]), num(b.values[v])]),
  ];
  return (
    <>
      <Hero title="Game day" tag={"Week " + d.week + " · PvP"}>
        <p>Previews, scouting & final scores</p>
      </Hero>
      {!d.fresh && (
        <p>Last available snapshot. Refresh after the next Dynasty sync.</p>
      )}
      <section id="scout">
        <div className="gx-bar">
          <h2>Scout a matchup</h2>
          <Link
            href={"/history?school=" + encodeURIComponent(name) + "#rivalries"}
          >
            Series history →
          </Link>
        </div>
        <div className="gx-vs">
          {[name, opponent].map((s, i) => (
            <select
              key={i}
              aria-label={i ? "Opponent" : "First school"}
              value={s}
              onChange={(e) =>
                i ? setOpponent(e.target.value) : select(e.target.value)
              }
            >
              {d.scouts
                .filter((t) => !i || t.name !== name)
                .map((t) => (
                  <option key={t.name}>{t.name}</option>
                ))}
            </select>
          ))}
        </div>
        <small>Current season stats · Pass share uses offensive yards</small>
        {rows.map(([k, v, w]) => (
          <div className="gx-stat" key={k}>
            <b>{v ?? "—"}</b>
            <small>{k}</small>
            <b>{w ?? "—"}</b>
          </div>
        ))}
        <div className="gx-grid">
          {[a, b].map((t) => (
            <article key={t.name}>
              <Link href={school(t.name)}>
                <SchoolName name={t.name} /> →
              </Link>
              <p>
                {t.share == null
                  ? "Yardage pending"
                  : t.share >= 60
                    ? "Pass-heavy attack"
                    : t.share <= 40
                      ? "Run-heavy attack"
                      : "Balanced attack"}
                {t.defenseRank &&
                t.defenseRank > Math.ceil(d.scouts.length * 0.75)
                  ? " · Bottom quarter in points allowed"
                  : ""}
              </p>
              {t.stars.map((s) => (
                <div key={s.label}>
                  {s.name} · {num(s.value)} {s.label}
                </div>
              ))}
              <small>{t.form.join(" / ")}</small>
            </article>
          ))}
        </div>
      </section>
      <div className="gx-bar">
        <h2>Week {d.week} slate</h2>
        <Link href="/#picks">Betting →</Link>
      </div>
      {!d.games.length && <p>No verified PvP games for this week.</p>}
      {[...d.games]
        .sort((x, y) => Number(y === mine) - Number(x === mine))
        .map((g) => (
          <section key={g.id}>
            <div className="gx-bar">
              <small>
                {g.final ? "FINAL" : "PREVIEW"} · {g.label || "Line pending"}
              </small>
              <a href="#scout" onClick={() => select(g.away)}>
                Compare ↑
              </a>
            </div>
            <h2>
              <SchoolName name={g.away} player size={30} />{" "}
              {g.final && <Score player value={g.final.away} />}{" "}
              <em>{g.final ? "–" : "at"}</em>{" "}
              <SchoolName name={g.home} player size={30} />{" "}
              {g.final && <Score player value={g.final.home} />}
            </h2>
            {g.series && <small>{g.series}</small>}
            {g.angle && <p>Key matchup · {g.angle}</p>}
            {g.projection && (
              <p>
                {g.saved ? "Opening projection" : "Model projection"} ·{" "}
                {g.projection.away}–{g.projection.home} · {g.away}{" "}
                {g.projection.awayChance}% · Total {g.projection.total}
              </p>
            )}
            {g.info ? (
              <>
                <h3>{g.info.headline}</h3>
                <p>{g.info.periods}</p>
                <p>{g.info.turnovers}</p>
                {g.info.stars.map((s) => (
                  <p key={s}>{s}</p>
                ))}
                <small>{g.info.forecast}</small>
              </>
            ) : (
              g.final && <p>Individual box score pending.</p>
            )}
            {g.ats && <p>Spread result · {g.ats}</p>}
          </section>
        ))}
      <small>
        Projections blend the spread (70%) and scoring matchup (30%). Win
        chances use a logistic estimate. Only predictions stored at publication
        are graded.
      </small>
    </>
  );
}
function FinalLine({ game }: { game: Issue["results"][number] }) {
  const { first, second } = game;
  return (
    <>
      <SchoolName name={first.name} player={first.player} rank={first.poll} />{" "}
      <Scores
        final={first.score + "–" + second.score}
        first={first.player}
        second={second.player}
      />{" "}
      <SchoolName
        name={second.name}
        player={second.player}
        rank={second.poll}
      />
    </>
  );
}
function Paper({ d }: { d: Issue }) {
  const results = new Map(d.results.map((g) => [g.line, g]));
  return (
    <>
      <Hero
        title="SportsCenter"
        tag={
          d.season +
          " · Week " +
          d.week +
          " · " +
          (d.provisional ? "Updating" : "Weekly edition")
        }
      >
        <p>Genesis Dynasty</p>
      </Hero>
      {d.discordPreview && (
        <details id="discord" open={param("view") === "discord"}>
          <summary>
            <b>Discord preview · Week {d.week}</b>
            <small>Read only</small>
          </summary>
          <RecapPreview card={d.discordPreview} />
          <p>
            Preview only. This page cannot send messages or advance the league.
          </p>
        </details>
      )}
      <section>
        <small>
          {d.features?.headline ? "TRASH TALK OF THE WEEK" : "TOP STORY"}
        </small>
        <h2>{d.features?.headline ?? d.lead}</h2>
        <p>{d.discordPreview?.description ?? d.story}</p>
        {d.disconnects?.map((line) => (
          <p key={line}>* {line} · Disconnect. Commissioner-approved final.</p>
        ))}
        <Link href={"/gameday?week=" + d.week}>Game reports →</Link>
      </section>
      {!!d.tiers?.length && <details>
        <summary><b>Week {d.current} Power Rankings · All Four Tiers</b></summary>
        <p>Genesis model through Week {d.week}. Movement compares the previous model order. National ranks reflect the current poll.</p>
        {d.tiers.map(t=><article key={t.name}><h3 style={{whiteSpace:"pre-line"}}>{t.name}</h3><p style={{whiteSpace:"pre-line"}}>{t.body}</p></article>)}
      </details>}
      {d.features && (
        <div className="gx-grid sc-features">
          {d.features.disappointment && (
            <article>
              <h3>Biggest disappointment</h3>
              {d.features.disappointment}
              <small>
                Largest loss by a ranked team in PvP. Unranked teams qualify
                only if no ranked team lost and the margin reached 21.
              </small>
            </article>
          )}
          {d.features.stat && (
            <article>
              <h3>Stat of the week</h3>
              {d.features.stat}
            </article>
          )}
        </div>
      )}
      <div className="gx-grid">
        <section>
          <h2>{d.features?.games.length ? "Game by Game" : "Scoreboard"}</h2>
          {!!d.results.length && <ScheduleKey />}
          {d.features?.games.map((g) => (
            <article key={g.score}>
              <small>{g.pvp?"PvP":"vs CPU"}{g.upset?" · RANKED UPSET":""}</small>
              <b>
                {results.has(g.score) ? (
                  <FinalLine game={results.get(g.score)!} />
                ) : (
                  g.score
                )}
              </b>
              <p style={{whiteSpace:"pre-line"}}>{g.story}</p>
              {g.next.map(line=><p key={line}><strong>Week {d.week+1} · </strong>{line}</p>)}
            </article>
          ))}
          {d.results
            .filter((g) => !d.features?.games.some(item=>item.score===g.line))
            .map((g) => (
              <p key={g.line}>
                <b>{g.upset ? "Upset" : g.pvp ? "PvP" : "CPU"}</b> ·{" "}
                <FinalLine game={g} />
              </p>
            ))}
          {!d.results.length && <p>Waiting for the first final.</p>}
          {d.rankings.length > 0 && (
            <>
              <h3>Top five</h3>
              {d.rankings.map((t) => (
                <p key={t.name}>
                  #{t.rank} {t.name} {t.change ? signed(t.change) : ""}
                </p>
              ))}
            </>
          )}
          <Link href="/newsroom">Power rankings →</Link>
        </section>
        <section>
          <h2>Honor roll</h2>
          {d.players.map((p) => (
            <article key={p.kind + p.name + p.school}>
              <small>{p.kind}</small>
              <h3>
                {p.name} · <SchoolName name={p.school} />
              </h3>
              <p>{p.line}</p>
            </article>
          ))}
          {d.extras.map((a) => (
            <p key={a.title}>
              <b>{a.title}</b> · {a.name} · {a.detail}
            </p>
          ))}
          <Link href={"/awards?week=" + d.week}>Weekly awards →</Link>
        </section>
      </div>
      <section>
        <h2>On the trail</h2>
        {d.recruiting?.classes ? <ClassLeaders table={d.recruiting.classes} /> : <p>Top 10 Genesis Classes · Waiting for verified rankings.</p>}
        <h3>Big Movers{d.recruiting?.classes ? " · Week "+d.recruiting.classes.week:""}</h3>
        {d.recruiting?.movers.map(line=><p key={line}>{line}</p>) ?? <p>Waiting for weekly rankings.</p>}
        <h3>Hard Commits · Week {d.week}</h3>
        {d.recruiting?.steal && (
          <article>
            <small>Recruiting steal of the week</small>
            <h3>
              <RecruitingText text={d.recruiting.steal} />
            </h3>
          </article>
        )}
        {d.recruiting?.moves.length ? (
          d.recruiting.moves.map((m, i) => (
            <p key={i}>
              <RecruitStars stars={m.stars} /> {m.position} · {m.headline}{(m.nationalRank??0)>0?" · National #"+m.nationalRank:""}
            </p>
          ))
        ) : (
          <p>{d.recruiting?.pending ?? "Waiting for verified recruiting activity."}</p>
        )}
        {!!d.recruiting?.battles.length && (
          <>
            <h3>Recruiting battles</h3>
            {d.recruiting.battles.map((p, i) => (
              <p key={i}>
                <b>
                  <RecruitStars stars={p.stars} /> {p.pos} {p.name}
                </b>{" "}
                · {p.stage} · {p.targets.join(" vs. ")}
              </p>
            ))}
          </>
        )}
        <Link href={"/recruiting?week=" + d.week + "#updates"}>
          Recruiting news →
        </Link>
      </section>
    </>
  );
}
function Coaches({ data }: { data: Profiles }) {
  const [name, select] = useState(
    () =>
      data.find(
        (p) => p.current === param("school") || p.name === param("name"),
      )?.name ?? data[0]?.name,
  );
  const c = data.find((p) => p.name === name) ?? data[0];
  if (!c) return <p>No verified coach records yet.</p>;
  return (
    <>
      <Hero
        title={c.name}
        tag={"#" + c.rank + " · " + c.points + " Legacy points"}
      >
        <p>
          {c.current ?? "Former coach"} · {c.wins}–{c.losses} overall ·{" "}
          {c.pvpWins}–{c.pvpLosses} PvP
        </p>
      </Hero>
      <div className="gx-bar">
        <select
          aria-label="Coach"
          value={c.name}
          onChange={(e) => {
            select(e.target.value);
            history.replaceState(
              history.state,
              "",
              "/coaches?name=" + encodeURIComponent(e.target.value),
            );
          }}
        >
          {data.map((t) => (
            <option key={t.name} value={t.name}>
              {t.name} · {t.current || "Alumni"}
            </option>
          ))}
        </select>
        <Link href="/legacy">Legacy standings →</Link>
      </div>
      <section>
        <h2>Coaching résumé</h2>
        <p>{c.teams.join(" → ")}</p>
        <p>Best win streak · {c.best}</p>
        {c.signature && (
          <article>
            <small>Largest recorded PvP win</small>
            <h3>{c.signature}</h3>
          </article>
        )}
        {c.titles.map((t) => (
          <p key={t}>🏆 {t}</p>
        ))}
        {c.recruits && (
          <p>
            Current program · #{c.recruits.rank} recruiting class ·{" "}
            {c.recruits.commits} commits · {c.recruits.blue} four and five stars
          </p>
        )}
        {c.upsets.map((t) => (
          <p key={t}>Current program upset · {t}</p>
        ))}
        {c.current && <Link href={school(c.current)}>Open {c.current} →</Link>}
      </section>
      <section>
        <h2>Season history</h2>
        {c.seasons.map((s) => (
          <div className="gx-row" key={s.year}>
            <b>{s.year}</b>
            <span>{s.teams.join(", ")}</span>
            <strong>
              {s.wins}–{s.losses}
            </strong>
          </div>
        ))}
        <small>
          Based on recorded finals and credited titles. Early seasons have
          partial coverage.
        </small>
      </section>
    </>
  );
}
function StatLine({ stats }: { stats: Record<string, number> }) {
  return (
    <p>
      {Object.entries(stats)
        .map(([k, v]) => num(v) + " " + statLabel(k).toLowerCase())
        .join(" · ") || "No tracked production yet."}
    </p>
  );
}
function Player({ p, open = false }: { p: Athlete; open?: boolean }) {
  return (
    <details open={open || undefined}>
      <summary>
        <span>
          <b>
            {p.pos} · {p.name}
          </b>
          <small>
            {p.school} · {p.year} {p.redshirt ? "· Redshirt" : ""}
          </small>
        </span>
        <strong>
          {p.overall} OVR {p.gain != null && "(" + signed(p.gain) + ")"}
        </strong>
      </summary>
      <article>
        <h3>
          #{p.number} {p.name}
        </h3>
        <p>
          {[
            p.archetype,
            p.hometown,
            p.height && Math.floor(p.height / 12) + "′" + (p.height % 12) + "″",
            p.weight && p.weight + " lb",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <small>Season performance · {num(p.impact)} impact points</small>
        <StatLine stats={p.stats} />
        <small>Development</small>
        <p>
          {p.track.length
            ? p.track.map((s) => s.label + " · " + s.overall).join(" → ")
            : "Waiting for the first rating snapshot."}
        </p>
        {p.previous.map((s) => (
          <div key={s.year}>
            <small>
              {s.year} · {s.school} · {s.games} games
            </small>
            <StatLine stats={s.stats} />
          </div>
        ))}
        {!p.previous.length && (
          <p>No completed seasons in the career feed yet.</p>
        )}
        <a
          href={
            "/programs?school=" +
            encodeURIComponent(p.school) +
            "&player=" +
            p.id
          }
        >
          Player profile →
        </a>
      </article>
    </details>
  );
}
const tabs = [
  "Roster",
  "Depth chart",
  "Player tracker",
  "Recruiting intel",
  "Development",
  "Freshmen",
  "All-Genesis",
  "Seniors",
  "School grades",
  "NIL",
  "Signing day",
  "Transfer portal",
] as const;
function Roster({
  data: d,
}: {
  data: Programs & { myTeam?: string | null; coaches?: Record<string, string> };
}) {
  const [name, setName] = useState(param("school") || d.myTeam || ""),
    [tab, setTab] = useState<(typeof tabs)[number]>(
      param("view") === "scouting"
        ? "Recruiting intel"
        : param("view") === "depth"
          ? "Depth chart"
          : param("view") === "tracker"
            ? "Player tracker"
            : "Roster",
    ),
    [filter, set] = useState(""),
    [pos, position] = useState("");
  const [player, focus] = useState(param("player"));
  const t = d.schools.find((s) => s.name === name) ?? d.schools[0];
  const all = d.schools.flatMap((s) => s.players),
    fits = (p: Athlete) =>
      (!pos || p.pos === pos) &&
      p.name.toLowerCase().includes(filter.toLowerCase().trim());
  const list = (tab === "Roster" && filter ? all : t.players).filter(fits);
  const classes = d.classes,
    order = allGenesis(all);
  const profile = t.players.find((p) => String(p.id) === player);
  return (
    <>
      <Hero tag={d.season + " · " + d.week + " · Programs"} title={t.name}>
        <p>
          {t.players.length} players ·{" "}
          {t.players.filter((p) => p.year === "SR").length} seniors
        </p>
      </Hero>
      <div className="gx-bar">
        <select
          aria-label="Program"
          value={t.name}
          onChange={(e) => {
            setName(e.target.value);
            focus(null);
            setTab("Roster");
            position("");
            set("");
            history.replaceState(
              history.state,
              "",
              "/programs?school=" + encodeURIComponent(e.target.value),
            );
          }}
        >
          {d.schools.map((s) => (
            <option key={s.name}>{s.name}</option>
          ))}
        </select>
        <Link href={school(t.name)}>Schedule & recruits →</Link>
      </div>
      <div className="gx-tabs">
        {tabs.map((s) => (
          <button
            key={s}
            aria-pressed={s === tab}
            onClick={() => {
              setTab(s);
              focus(null);
              position("");
              set("");
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {(tab === "Depth chart" ||
        tab === "Player tracker" ||
        tab === "Recruiting intel") && (
        <Planning
          key={t.name + d.season}
          tab={tab}
          all={d.schools}
          school={t}
          mine={d.myTeam === t.name}
          version={d.version}
          season={d.season}
        />
      )}
      {tab === "Roster" && (
        <section>
          {profile && (
            <>
              <Player p={profile} open />
              <button onClick={() => focus(null)}>Full roster →</button>
            </>
          )}
          {!profile && (
            <>
              <div className="gx-bar">
                <input
                  aria-label="Search players"
                  value={filter}
                  placeholder="Search all Genesis players"
                  onChange={(e) => set(e.target.value)}
                />
                <select
                  aria-label="Position"
                  value={pos}
                  onChange={(e) => position(e.target.value)}
                >
                  <option value="">All positions</option>
                  {[...new Set(all.map((p) => p.pos))].sort().map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </div>
              <small>
                {list.length} matches · Select a player to see stats and career
              </small>
              {list.slice(0, 120).map((p) => (
                <Player p={p} key={p.id} />
              ))}
              {list.length > 120 && (
                <p>Showing 120. Narrow the search to see more.</p>
              )}
            </>
          )}
        </section>
      )}
      {tab === "Development" && (
        <section>
          <h2>Player development by coach</h2>
          <p>
            Average OVR change since the earliest available snapshot. Only
            players with two or more readings count.
          </p>
          {[...d.schools]
            .filter((s) => s.growth != null)
            .sort((a, b) => b.growth! - a.growth!)
            .map((s) => (
              <div className="gx-row" key={s.name}>
                <b>
                  {s.name}
                  {d.coaches?.[s.name] && (
                    <small>
                      <Link
                        href={"/coaches?school=" + encodeURIComponent(s.name)}
                      >
                        {d.coaches[s.name]} →
                      </Link>
                    </small>
                  )}
                </b>
                <small>{s.tracked} players</small>
                <strong>{signed(s.growth)} OVR</strong>
              </div>
            ))}
          {!d.schools.some((s) => s.tracked) && (
            <p>Rankings begin when two rating snapshots are available.</p>
          )}
          <h3>{t.name} progression</h3>
          {[...t.players]
            .sort((a, b) => (b.gain ?? -100) - (a.gain ?? -100))
            .map((p) => (
              <Player key={p.id} p={p} />
            ))}
        </section>
      )}
      {(tab === "Freshmen" || tab === "All-Genesis") && (
        <section>
          <h2>
            {tab === "Freshmen" ? "Freshman impact" : tab + " · Projected"}
          </h2>
          <p>
            Season impact rewards yardage, touchdowns, catches, tackles,
            takeaways, sacks, blocking and kicking. Only players with tracked
            production qualify.
          </p>
          {tab === "Freshmen"
            ? all
                .filter((p) => p.year === "FR" && p.impact > 0)
                .sort((a, b) => b.impact - a.impact)
                .slice(0, 25)
                .map((p) => <Player key={p.id} p={p} />)
            : [1, 2].map((i) => (
                <div key={i}>
                  <h3>{i === 1 ? "First" : "Second"} team</h3>
                  {order
                    .filter((s) => s.tier === i)
                    .map(({ p }) => (
                      <Player key={p.id} p={p} />
                    ))}
                </div>
              ))}
        </section>
      )}
      {tab === "Seniors" && (
        <section>
          <h2>Returning production</h2>
          <p>
            Projected share from non-seniors. Transfers, redshirts and early
            departures can change these figures.
          </p>
          {t.production.map((p) => (
            <div key={p.key} className="gx-row">
              <b>{statLabel(p.key)}</b>
              <span>{num(p.senior)} from seniors</span>
              <strong>{p.remaining == null ? "—" : p.remaining + "%"}</strong>
            </div>
          ))}
          <h3>Senior class</h3>
          {t.players
            .filter((p) => p.year === "SR")
            .map((p) => (
              <Player key={p.id} p={p} />
            ))}
        </section>
      )}
      {tab === "School grades" && (
        <section>
          <h2>Recruiting pitches</h2>
          {t.grades.map((g) => (
            <div key={g.name} className="gx-row">
              <b>{g.name}</b>
              <small>#{g.rank}</small>
              <strong>{g.letter}</strong>
            </div>
          ))}
          {!t.grades.length && <p>Grades pending for this program.</p>}
        </section>
      )}
      {tab === "NIL" && (
        <section>
          <h2>NIL spending</h2>
          <p>
            Roster spending by school in game units. Select a program for its
            position groups.
          </p>
          {[...d.schools]
            .sort((a, b) => (b.nil?.total ?? 0) - (a.nil?.total ?? 0))
            .map((s, i) => (
              <details key={s.name}>
                <summary>
                  <b>
                    {i + 1}. <SchoolName name={s.name} />
                  </b>
                  <strong>{num(s.nil?.total)}</strong>
                </summary>
                <p>
                  {Object.entries(s.nil || {})
                    .filter(([k]) => k !== "total")
                    .map(([k, v]) => k.toUpperCase() + " " + num(v))
                    .join(" · ")}
                </p>
              </details>
            ))}
        </section>
      )}
      {(tab === "Signing day" || tab === "Transfer portal") && (
        <section>
          <h2>{tab} · Genesis</h2>
          {!classes ? (
            <p>Recruiting data pending.</p>
          ) : tab === "Signing day" ? (
            <>
              <p>
                {classes.signings.length} confirmed signings. Commitments remain
                separate until signed.
              </p>
              {[...classes.summary]
                .sort((a, b) => b.signed - a.signed || b.points! - a.points!)
                .map((s) => (
                  <details key={s.name}>
                    <summary>
                      <span>
                        <b>
                          <SchoolName name={s.name} />
                        </b>
                        <small>
                          {s.commits} commitments · {s.blue} blue chips
                        </small>
                      </span>
                      <strong>{s.signed} signed</strong>
                    </summary>
                    <p>
                      Class rank {s.rank ? "#" + s.rank : "—"} · Top commitment{" "}
                      {s.best ? <RecruitingText text={s.best} /> : "pending"}
                    </p>
                    {classes.signings
                      .filter((p) => p.school === s.name)
                      .map((p) => (
                        <p key={p.name + p.rank}>
                          <RecruitStars stars={p.stars} /> {p.pos} {p.name}
                        </p>
                      ))}
                  </details>
                ))}
            </>
          ) : classes.portal ? (
            <>
              <p>
                Net stars from committed arrivals minus confirmed departures.
                Only players with known destinations count.
              </p>
              {[...classes.summary]
                .sort((a, b) => b.net - a.net)
                .map((s) => (
                  <div key={s.name} className="gx-row">
                    <b>
                      <SchoolName name={s.name} />
                    </b>
                    <small>
                      {s.added} in · {s.lost} out
                    </small>
                    <strong>{signed(s.net)}★</strong>
                  </div>
                ))}
            </>
          ) : (
            <p>
              No confirmed transfers yet. The gains and losses board opens when
              Dynasty reports destinations.
            </p>
          )}
        </section>
      )}
    </>
  );
}
