"use client";
import { useState } from "react";
import Link from "next/link";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { Team } from "@/components/hub/Sections";
import {
  leaders,
  type LeagueStats,
  teamMetrics,
  playerMetrics,
} from "@/lib/leagueStats";

const number = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const schoolLink = (s: string) => "/teams?school=" + encodeURIComponent(s);
export function Stats() {
  const { result, login, busy, error, refresh } =
    useCommissionerFeed<LeagueStats>("/api/genesis/stats");
  if (!result)
    return (
      <section className="gw-setup">
        <h1>
          Stat <em>leaders</em>
        </h1>
        {login ? (
          <Link
            className="gh-btn"
            href={{
              pathname: "/login",
              query: { redirect: "/stats" + window.location.search },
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
          <p role="status">Checking the season stats…</p>
        )}
      </section>
    );
  return (
    <>
      <div className="ls-top">
        <div className="gh-kicker">
          {result.week.includes(String(result.season))
            ? result.week
            : result.season + " · " + result.week}{" "}
          · Genesis Dynasty
        </div>
        <button onClick={refresh} disabled={busy}>
          {busy ? "Refreshing…" : "Refresh ↻"}
        </button>
      </div>
      <h1>
        Stat <em>leaders</em>
      </h1>
      <p>
        Season stats ·{" "}
        {result.syncedAt
          ? "Dynasty sync " + new Date(result.syncedAt).toLocaleString()
          : "Sync time unavailable"}
      </p>
      <Board key={result.season} d={result} />
    </>
  );
}

function Board({ d }: { d: LeagueStats }) {
  const [school, choose] = useState(() => {
    const s = new URLSearchParams(location.search).get("school");
    return s && d.schools.includes(s) ? s : "";
  });
  const [tab, view] = useState("Players");
  const [metric, sort] = useState("passYards");
  const [limit, show] = useState(20);
  const players = tab === "Players";
  const fields: Record<string, string> = players ? playerMetrics : teamMetrics;
  const rows = leaders(
    players ? d.players : d.teams,
    metric,
    players ? school : "",
  );
  const categories = players
    ? ["passYards", "rushYards", "receivingYards"]
    : ["OffPointsPerGame", "DefPointsPerGame", "TurnoverDiff"];
  const select = (m: string) => {
    sort(m);
    show(20);
  };
  return (
    <>
      <div className="ls-top ls-options">
        <div role="group" aria-label="Stat views">
          {["Players", "Teams", "Heisman watch"].map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                view(t);
                select(t === "Teams" ? "OffPointsPerGame" : "passYards");
              }}
            >
              {t}
            </button>
          ))}
        </div>
        {players && (
          <select
            aria-label="Filter school"
            value={school}
            onChange={(e) => {
              choose(e.target.value);
              show(20);
            }}
          >
            <option value="">All Genesis schools</option>
            {d.schools.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        )}
      </div>
      {tab === "Heisman watch" ? (
        <section>
          <h2>National Heisman watch</h2>
          {!d.heisman.length && <p>No watch list available for this period.</p>}
          {d.heisman.map((p) => (
            <div key={p.rank} className="ls-row">
              <b>{p.rank}</b>
              <div>
                <strong>
                  {p.name} · {p.position}
                </strong>
                <small>
                  {p.school} · {p.line}
                </small>
              </div>
              <b>
                {p.change === null
                  ? "New"
                  : p.change > 0
                    ? "↑" + p.change
                    : p.change < 0
                      ? "↓" + Math.abs(p.change)
                      : "—"}
              </b>
            </div>
          ))}
        </section>
      ) : (
        <>
          <div className="ls-feature">
            {categories.map((k) => {
              const first = leaders(
                players ? d.players : d.teams,
                k,
                players ? school : "",
              )[0];
              return first ? (
                <button
                  key={k}
                  aria-pressed={metric === k}
                  onClick={() => select(k)}
                >
                  <small>{fields[k]}</small>
                  <b>{number(first.stats[k])}</b>
                  <strong>{first.name}</strong>
                  {players && (
                    <small>
                      {first.school} · {first.position}
                    </small>
                  )}
                </button>
              ) : null;
            })}
          </div>
          <section>
            <div className="ls-top">
              <h2>{players ? school || "Genesis players" : "Genesis teams"}</h2>
              <select
                value={metric}
                onChange={(e) => select(e.target.value)}
                aria-label="Statistic"
              >
                {Object.entries(fields).map(([k, t]) => (
                  <option key={k} value={k}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <p>
              {players
                ? "Players with a positive total. "
                : "Teams with recorded games. "}
              Select a row for more stats.
            </p>
            {!rows.length && (
              <p className="gh-empty">No matching stats for this period.</p>
            )}
            {rows.slice(0, limit).map((r, i) => (
              <details key={[tab, metric, r.school, r.name, i].join("-")}>
                <summary className="ls-row">
                  <b>
                    {rows.findIndex(
                      (t) => t.stats[metric] === r.stats[metric],
                    ) + 1}
                  </b>
                  <div>
                    {players ? (
                      <>
                        <strong>{r.name}</strong>
                        <small>
                          {r.position} · {r.school}
                        </small>
                      </>
                    ) : (
                      <Team name={r.school} />
                    )}
                  </div>
                  <b>
                    {number(r.stats[metric])} <span>＋</span>
                  </b>
                </summary>
                <dl>
                  {Object.entries(r.stats).map(([k, n]) => (
                    <div key={k}>
                      <dt>{fields[k]}</dt>
                      <dd>{number(n)}</dd>
                    </div>
                  ))}
                </dl>
                <Link href={schoolLink(r.school)}>View {r.school} →</Link>
              </details>
            ))}
            {limit < rows.length && (
              <button className="gh-btn" onClick={() => show(limit + 30)}>
                Show more
              </button>
            )}
          </section>
        </>
      )}
    </>
  );
}
