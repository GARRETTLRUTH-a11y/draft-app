"use client";
import {
  SchoolName,
  Score,
  ScheduleKey,
  Scores as ScorePair,
} from "@/components/School";
import { useArchiveTab } from "@/components/hub/HistoryTabs";
import { ArchivePage } from "./Archive";
import { useMemberView } from "@/components/hub/MemberView";
import { useState } from "react";
import Link from "next/link";
import { Team } from "@/components/hub/Sections";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import type { LeagueHistory } from "@/lib/leagueHistory";
import type { rankingWeeks } from "@/lib/newsroom";
import {
  records,
  conferences,
  rivalries,
  type Result,
  type Mode,
} from "@/lib/records";

type Feed = LeagueHistory & {
  weeks: ReturnType<typeof rankingWeeks>;
  archived: string[];
  storage: boolean;
};
const sections = [
  "Records",
  "Rivalries",
  "Champions",
  "Conferences",
  "Rankings",
] as const;
type Tab = (typeof sections)[number];
const stamp = (v: string | number) =>
  new Date(v).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
const pct = (n: number) => (100 * n).toFixed(1) + "%";
const meets = (s: string, q: string) =>
  s.toLowerCase().includes(q.toLowerCase().trim());
export function History() {
  const tab = useArchiveTab();
  const member = useMemberView();
  const { result, busy, error, refresh, login } = useCommissionerFeed<Feed>(
    "/api/genesis/history",
  );
  if (member && tab)
    return (
      <ArchivePage key={tab} kind={tab} history={result} historyError={error} />
    );
  if (!result)
    return (
      <section className="gw-setup" aria-live="polite">
        <div className="gh-kicker">
          <i />
          Genesis Dynasty
        </div>
        <h1>
          League <em>history</em>
        </h1>
        {login ? (
          <>
            <p>
              Sign in with the Genesis account to explore career records,
              rivalries, title games and past rankings.
            </p>
            <Link
              className="gh-btn"
              href={{
                pathname: "/login",
                query: {
                  redirect:
                    "/history" +
                    window.location.search +
                    (["#rankings", "#rivalries"].includes(location.hash)
                      ? location.hash
                      : ""),
                },
              }}
            >
              League sign-in →
            </Link>
          </>
        ) : error ? (
          <>
            <p role="alert">{error}</p>
            <button className="gh-btn" onClick={refresh}>
              Retry
            </button>
          </>
        ) : (
          <p>Checking final scores and championship games…</p>
        )}
      </section>
    );
  return <Book d={result} refresh={refresh} busy={busy} />;
}
function Book({
  d,
  busy,
  refresh,
}: {
  d: Feed;
  busy: boolean;
  refresh: () => void;
}) {
  const [tab, setTab] = useState<Tab>(() =>
    window.location.hash === "#rankings"
      ? "Rankings"
      : location.hash === "#rivalries"
        ? "Rivalries"
        : "Records",
  );
  const [year, select] = useState("");
  const [mode, setMode] = useState<Mode>(() =>
    new URLSearchParams(location.search).has("school") ? "Schools" : "Coaches",
  );
  const [pvp, setPvp] = useState(false);
  const years = Array.from(
    new Set([
      d.season,
      ...d.games.map((g) => g.year),
      ...d.titles.map((g) => g.year),
      ...d.awards.map((g) => g.year),
    ]),
  ).sort((x, y) => y - x);
  const match = (g: { year: number }) => !year || g.year === Number(year);
  const games = d.games.filter(match);
  const titles = d.titles.filter(match);
  const champ = d.titles.find((t) => t.national);
  const choose = (t: Tab) => {
    setTab(t);
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname +
        (t === "Rankings"
          ? "#rankings"
          : t === "Rivalries"
            ? window.location.search + "#rivalries"
            : ""),
    );
  };
  return (
    <>
      <section className="hb-hero">
        <div className="gh-kicker">
          <i />
          Genesis Dynasty
        </div>
        <h1>
          League <em>history</em>
        </h1>
        <div className="hb-numbers">
          {[
            [years.length, "Seasons"],
            [d.games.length, "Recorded finals"],
            [d.games.filter((g) => g.pvp).length, "PvP games"],
          ].map(([n, label]) => (
            <div key={label}>
              <b>{n}</b>
              {label}
            </div>
          ))}
        </div>
        {champ && (
          <button
            onClick={() => {
              select(String(champ.year));
              choose("Champions");
            }}
            className="hb-champ"
          >
            <span>{champ.year} National Champion</span>
            <strong>{champ.winner}</strong>
            <span>
              {champ.score} vs {champ.loser} →
            </span>
          </button>
        )}
      </section>
      <div className="hb-row hb-sync">
        <span>Dynasty sync · {d.syncedAt ? stamp(d.syncedAt) : "Unknown"}</span>
        <button disabled={busy} onClick={refresh}>
          {busy ? "Refreshing…" : "Refresh ↻"}
        </button>
      </div>
      {!d.fresh && (
        <p className="gw-warning">
          Sync delayed. Current results may be incomplete.
        </p>
      )}
      {(!d.honorsAvailable || !!d.missing.length) && (
        <p className="gw-warning">
          {!d.honorsAvailable && "Championship and award data unavailable. "}
          {!!d.missing.length &&
            "Missing schedules for " + d.missing.join(", ") + ". "}
          Refresh to retry.
        </p>
      )}
      <details className="hb-source">
        <summary>Partial historical coverage · How games count</summary>
        <p>
          Dynasty schedules cover {d.apiYears.join(", ")}. Earlier records use
          dated room scores and Dynasty title games. A team counts only when a
          person controlled it. Coaches follow recorded names across schools.
          Different aliases stay separate and unidentified coaches receive no
          credit.
        </p>
        <p>
          Streaks cover recorded games only. Historical gaps may hide a loss or
          a win. A title game and a matching room score count once. Recorded
          title winners include CPU schools.
        </p>
        <p>
          Excluded entries include {d.skipped.undated} without a usable season,{" "}
          {d.skipped.unusable} incomplete, {d.skipped.conflicting} conflicting,{" "}
          {d.skipped.duplicate} duplicates and {d.skipped.superseded} replaced
          by schedules. Voided matchups are excluded.
        </p>
      </details>
      <div role="group" aria-label="History sections" className="hb-tabs">
        {sections.map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => choose(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab !== "Rankings" && (
        <div className="hb-row hb-tools">
          <select
            value={year}
            aria-label="Season"
            onChange={(e) => select(e.target.value)}
          >
            <option value="">All seasons</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
          {(tab === "Records" || tab === "Rivalries") && (
            <div className="hb-segment">
              {(["Coaches", "Schools"] as const).map((m) => (
                <button
                  key={m}
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
          {tab === "Records" && (
            <label>
              <input
                type="checkbox"
                checked={pvp}
                onChange={(e) => setPvp(e.target.checked)}
              />{" "}
              PvP only
            </label>
          )}
        </div>
      )}
      {tab === "Records" ? (
        <Leaders
          games={games.filter((g) => !pvp || g.pvp)}
          mode={mode}
          key={mode}
        />
      ) : tab === "Rivalries" ? (
        <Series games={games} mode={mode} key={mode + year} />
      ) : tab === "Champions" ? (
        <Honors titles={titles} awards={d.awards.filter(match)} />
      ) : tab === "Conferences" ? (
        <League games={games} titles={titles} />
      ) : (
        <Archive d={d} />
      )}
    </>
  );
}
function Scores({ games }: { games: Result[] }) {
  return (
    <>
      {" "}
      <ScheduleKey />
      <div className="hb-scores">
        {[...games].reverse().map((g, i) => (
          <div key={i}>
            <small>
              {g.year} · {g.stage} · {g.pvp ? "PvP" : "CPU"}{g.ruling?" * "+g.ruling:""} · {g.source}
            </small>
            {[g.a, g.b]
              .sort((a, b) => b.score - a.score)
              .map((p) => (
                <div className="hb-row" key={p.team}>
                  <div>
                    <SchoolName name={p.team} player={p.human} />{" "}
                    <span className="hb-coach">
                      {p.coach || (!p.human ? "CPU" : "")}
                    </span>
                  </div>
                  <b>
                    <Score value={p.score} player={p.human} />
                  </b>
                </div>
              ))}
          </div>
        ))}
      </div>
    </>
  );
}
function LeadersList({ names }: { names: string[] }) {
  if (names.length <= 2) return <span>{names.join(" · ") || "—"}</span>;
  return (
    <details>
      <summary>{names.length} tied +</summary>
      <span>{names.join(" · ")}</span>
    </details>
  );
}
function Leaders({ games, mode }: { games: Result[]; mode: Mode }) {
  const [q, search] = useState("");
  const [sort, order] = useState("wins");
  const all = records(games, mode);
  const streak = all.reduce((a, t) => Math.max(t.best, a), 0);
  const points = games.reduce(
    (a, g) => Math.max(a, g.a.human ? g.a.score : 0, g.b.human ? g.b.score : 0),
    0,
  );
  const high = games.find((g) =>
    [g.a, g.b].some((t) => t.human && t.score === points),
  );
  const line = all.filter((t) => meets([t.name, ...t.teams].join(" "), q));
  if (sort === "rate") line.sort((a, b) => b.pct - a.pct);
  if (sort === "best") line.sort((a, b) => b.best - a.best);
  if (sort === "pvp") line.sort((a, b) => b.pvpWins - a.pvpWins);
  return (
    <>
      {all.length > 0 && (
        <div className="hb-cards">
          <article>
            <small>Most wins</small>
            <b>{all[0].wins}</b>
            <LeadersList
              names={all
                .filter((t) => t.wins === all[0].wins)
                .map((t) => t.name)}
            />
          </article>
          <article>
            <small>Best win streak</small>
            <b>{streak}</b>
            <LeadersList
              names={
                streak
                  ? all.filter((t) => t.best === streak).map((t) => t.name)
                  : []
              }
            />
          </article>
          <article>
            <small>Most points in a game</small>
            <b>{points}</b>
            <span>
              {high &&
                [high.a, high.b].find((p) => p.human && p.score === points)
                  ?.team}{" "}
              · {high?.year}
            </span>
          </article>
        </div>
      )}
      <section>
        <div className="hb-row">
          <h2>{mode === "Coaches" ? "Coaching" : "School"} records</h2>
          <div className="hb-controls">
            <input
              type="search"
              placeholder="Find a coach or school"
              aria-label="Search records"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Sort records"
              value={sort}
              onChange={(e) => order(e.target.value)}
            >
              <option value="wins">Wins</option>
              <option value="rate">Win rate</option>
              <option value="best">Best streak</option>
              <option value="pvp">PvP wins</option>
            </select>
          </div>
        </div>
        <p>Open a row to see scores, opponents and the source of each entry.</p>
        <div className="hb-line hb-head">
          <span>{mode === "Coaches" ? "Coach" : "School"}</span>
          <span>W–L</span>
          <span>Win %</span>
          <span className="hb-wide">PvP</span>
          <span>Run</span>
          <span className="hb-wide">Best</span>
          <span />
        </div>
        {line.map((r) => (
          <details className="hb-detail" key={r.name}>
            <summary className="hb-line">
              <span className="hb-person">
                {mode === "Coaches" ? (
                  <>
                    <b>{r.name}</b>
                    <small>{r.teams.join(" · ")}</small>
                  </>
                ) : (
                  <Team name={r.name} />
                )}
              </span>
              <b>
                {r.wins}–{r.losses}
              </b>
              <span>{pct(r.pct)}</span>
              <span className="hb-wide">
                {r.pvpWins}–{r.pvpLosses}
              </span>
              <span className={r.run > 0 ? "gw-good" : "hb-loss"}>
                {r.run > 0 ? "W" : "L"}
                {Math.abs(r.run)}
              </span>
              <span className="hb-wide">{r.best}</span>
              <i />
            </summary>
            <p>
              PvP {r.pvpWins}–{r.pvpLosses} · Longest win streak {r.best} ·{" "}
              {r.pf} points scored · {r.pa} allowed
            </p>
            {mode === "Coaches" && (
              <Link
                className="hb-download"
                href={"/legacy#coach=" + encodeURIComponent(r.name)}
              >
                View coach legacy →
              </Link>
            )}
            <Scores games={r.games} />
          </details>
        ))}
        {!line.length && <p>No matching records.</p>}
      </section>
    </>
  );
}
function Series({ games, mode }: { games: Result[]; mode: Mode }) {
  const pairs = rivalries(games, mode);
  const [a, setA] = useState(() =>
      mode === "Schools"
        ? new URLSearchParams(location.search).get("school") || ""
        : "",
    ),
    [b, setB] = useState("");
  const [sort, setSort] = useState("meetings");
  const choices = Array.from(
    new Set(pairs.flatMap((p) => [p.left, p.right])),
  ).sort();
  const has = (p: (typeof pairs)[number], s: string) =>
    !s || p.left === s || p.right === s;
  if (a && !choices.includes(a)) choices.push(a);
  const opponents = choices.filter(
    (c) => c !== a && pairs.some((p) => has(p, a) && has(p, c)),
  );
  const rows = pairs.filter(
    (p) => has(p, a) && has(p, b) && (sort !== "close" || p.games.length > 1),
  );
  if (sort === "streak") rows.sort((x, y) => y.streak - x.streak);
  if (sort === "close") rows.sort((x, y) => (x.margin ?? Infinity) - (y.margin ?? Infinity));
  if (sort === "recent")
    rows.sort(
      (x, y) =>
        y.games.at(-1)!.year - x.games.at(-1)!.year ||
        y.games.at(-1)!.order - x.games.at(-1)!.order,
    );
  return (
    <section>
      <div className="hb-row">
        <h2>Rivalry tracker</h2>
        <select
          aria-label="Sort rivalries"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="meetings">Most meetings</option>
          <option value="streak">Longest active streak</option>
          <option value="close">Closest series · 2+ games</option>
          <option value="recent">Latest meeting</option>
        </select>
        <div className="hb-controls">
          <select
            aria-label="First rival"
            value={a}
            onChange={(e) => {
              setA(e.target.value);
              setB("");
            }}
          >
            <option value="">All {mode.toLowerCase()}</option>
            {choices.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <select
            aria-label="Opponent"
            value={b}
            onChange={(e) => setB(e.target.value)}
            disabled={!a}
          >
            <option value="">Any opponent</option>
            {opponents.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </div>
      </div>
      <p>
        PvP wins in recorded meetings, left to right. Expand a matchup for every
        final.
      </p>
      {rows.map((r) => (
        <details
          key={[r.left, r.right, a, b].join("/")}
          className="hb-detail"
          open={rows.length === 1}
        >
          <summary className="hb-duel">
            <b>{r.left}</b>
            <strong>
              {r.wins} – {r.losses}
            </strong>
            <b>{r.right}</b>
            <i />
            <small className="hb-last">
              {r.last.winner}{" "}
              {r.streak > 1
                ? "has won " + r.streak + " straight"
                : "won the last meeting"}{" "}
              · {r.last.score} · {r.last.stage}
            </small>
          </summary>
          {r.biggest && r.margin != null && <div className="hb-rival-facts">
            <span>
              Average margin <b>{r.margin.toFixed(1)} pts</b>
            </span>
            <span>
              Biggest win{" "}
              <b>
                {r.biggest.winner} {r.biggest.score}
              </b>{" "}
              · {r.biggest.stage}
            </span>
          </div>}
          <Scores games={r.games} />
        </details>
      ))}
      {!rows.length && <p>No meetings match these filters.</p>}
    </section>
  );
}
function Honors({
  titles,
  awards,
}: {
  titles: Feed["titles"];
  awards: Feed["awards"];
}) {
  const [only, setOnly] = useState(false);
  const shown = titles.filter((t) => !only || t.user || t.runnerUser);
  return (
    <>
      <section>
        <div className="hb-row">
          <h2>Championship games</h2>
          <label>
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => setOnly(e.target.checked)}
            />{" "}
            With a user team
          </label>
        </div>
        <p>Winners appear first.</p>
        <ScheduleKey />
        {!shown.length && <p>No title games recorded for this selection.</p>}
        {shown.map((t, i) => (
          <div
            key={i}
            className={"hb-title " + (t.national ? "hb-national" : "")}
          >
            <small>
              {t.year} · {t.national ? "National championship" : t.conference}
            </small>
            <div className="hb-match">
              <SchoolName name={t.winner} player={t.user} size={21} />
              <b>
                {t.score ? (
                  <ScorePair
                    final={t.score}
                    first={t.user}
                    second={t.runnerUser}
                  />
                ) : (
                  "vs"
                )}
              </b>
              <SchoolName name={t.loser} player={t.runnerUser} size={21} />
            </div>
          </div>
        ))}
      </section>
      <section>
        <h2>Annual awards</h2>
        {Array.from(new Set(awards.map((t) => t.year)))
          .sort((a, b) => b - a)
          .map((y) => (
            <details key={y} className="hb-detail">
              <summary className="hb-row">
                {y} award winners
                <i />
              </summary>
              {awards
                .filter((t) => t.year === y)
                .map((t, i) => (
                  <div className="hb-award" key={i}>
                    <b>{t.title}</b>
                    <span>
                      {t.name} · {t.team} {t.position}
                    </span>
                  </div>
                ))}
            </details>
          ))}
        {!awards.length && <p>No awards recorded for this selection.</p>}
      </section>
    </>
  );
}
function League({
  games,
  titles,
}: {
  games: Result[];
  titles: Feed["titles"];
}) {
  const stats = conferences(games);
  const trophies = new Map<string, number>();
  for (const t of titles)
    if (!t.national && t.user)
      trophies.set(t.conference, (trophies.get(t.conference) ?? 0) + 1);
  return (
    <section>
      <h2>Conference performance</h2>
      <p>
        Cross-conference PvP games use membership from that season.{" "}
        {stats.counted} games counted · {stats.missing} without both
        affiliations.
      </p>
      {stats.rows.map((t) => (
        <div key={t.name} className="hb-conf">
          <div className="hb-row">
            <strong>{t.name}</strong>
            <b>
              {t.wins}–{t.losses} · {pct(t.pct)}
            </b>
          </div>
          <div className="hb-track">
            <div style={{ width: pct(t.pct) }} />
          </div>
          <small>
            Point differential {t.diff > 0 ? "+" : ""}
            {t.diff}
          </small>
        </div>
      ))}
      {!stats.rows.length && (
        <p>No cross-conference results with verified affiliations.</p>
      )}
      <h3>Conference titles won by users</h3>
      {[...trophies.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([n, v]) => (
          <div key={n} className="hb-award">
            <span>{n}</span>
            <b>{v}</b>
          </div>
        ))}
      {!trophies.size && <p>No user titles recorded for this selection.</p>}
    </section>
  );
}
function Archive({ d }: { d: Feed }) {
  const member = useMemberView();
  const weeks = [...d.weeks].reverse();
  const [choice, choose] = useState("");
  const w = weeks.find((t) => t.season + "/" + t.week === choice) ?? weeks[0];
  if (!w)
    return (
      <section>
        <h2>Power rankings archive</h2>
        <p>No weekly rankings are available yet.</p>
      </section>
    );
  const prev = weeks.find(
    (t) => t.season === w.season && t.week === w.week - 1,
  );
  const saved = d.archived.includes([w.season, w.week, w.version].join("/"));
  function download() {
    const a = document.createElement("a");
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(d.weeks, null, 2)], {
        type: "application/json",
      }),
    );
    a.href = url;
    a.download = "Genesis-Weekly-Rankings.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  return (
    <section>
      <div className="hb-row">
        <h2>Power rankings archive</h2>
        <select
          aria-label="Ranking week"
          value={w.season + "/" + w.week}
          onChange={(e) => choose(e.target.value)}
        >
          {weeks.map((v) => (
            <option
              key={v.season + "/" + v.week}
              value={v.season + "/" + v.week}
            >
              {v.season} · Week {v.week}
            </option>
          ))}
        </select>
      </div>
      <p>
        {w.rebuilt
          ? "Reconstructed using results through this week and ratings at reconstruction."
          : "Snapshot · " + stamp(w.asOf)}{" "}
        {member
          ? "Download to keep a copy of this season’s rankings."
          : saved
            ? "Saved in the private archive."
            : d.storage
              ? "Awaiting the next scheduled save."
              : "Temporary preview only. Download a copy to keep these rankings while private storage is offline."}
      </p>
      {w.rows.some((r) => r.provisional) && (
        <p className="gw-warning">
          Provisional rankings · Some final scores and standings disagree.{" "}
          <Link href="/newsroom">Compare records →</Link>
        </p>
      )}
      <div className="hb-row hb-download">
        <Link href="/newsroom">This week’s Newsroom →</Link>
        <button onClick={download}>Download all weeks ↓</button>
      </div>
      <div className="hb-match hb-head">
        <span>School</span>
        <span>W–L</span>
        <span>Score</span>
      </div>
      {w.rows.map((r) => {
        const old = prev?.rows.find((t) => t.name === r.name);
        const change = old ? old.rank - r.rank : 0;
        return (
          <div className="hb-match hb-standing" key={r.name}>
            <b>
              #{r.rank} &nbsp; {r.name}{" "}
              {!!change && (
                <small className={change > 0 ? "gw-good" : "hb-loss"}>
                  {change > 0 ? "↑" : "↓"}
                  {Math.abs(change)}
                </small>
              )}
            </b>
            <span>
              {r.wins}–{r.losses}
            </span>
            <strong>{r.score.toFixed(1)}</strong>
          </div>
        );
      })}
    </section>
  );
}
