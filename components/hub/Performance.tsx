"use client";
import { useState } from "react";
import type { ModelReport } from "@/lib/modelReport";
import "./performance.css";

const points = (v: number | null) => (v == null ? "—" : v.toFixed(1));
const diff = (v: number | null) =>
  v == null ? "—" : (v > 0 ? "+" : "") + points(v);
const line = (v: number | null, a: string, h: string) =>
  v === null ? "—" : v === 0 ? "Pick’em" : (v < 0 ? a : h) + " −" + Math.abs(v);
export function Performance({ data }: { data: ModelReport }) {
  const [scope, select] = useState(() => {
    const p = new URLSearchParams(window.location.search).get("week");
    return p !== null && data.weeks[Number(p)] ? p : "latest";
  });
  const latest = data.weeks[Math.max(0, data.current - 1)] ?? data.weeks.at(-1);
  const selected = scope === "latest" ? latest : data.weeks[Number(scope)];
  const r = selected ?? data.season;
  const week = selected?.week;
  const favCount = r.rows.length - r.even;
  const label =
    week == null
      ? "Season to date"
      : "Week " + week + (data.current === week ? " · in progress" : "");
  const ranked = r.trends.filter((t) => t.sample >= 3);
  const hi = ranked.find((t) => t.delta! > 0),
    lo = ranked.findLast((t) => t.delta! < 0);
  return (
    <section className="gm-report">
      <div className="gm-title">
        <div>
          <div className="gh-kicker">Genesis lines · {data.year}</div>
          <h2>{label}</h2>
        </div>
        <select
          value={scope}
          onChange={(e) => select(e.target.value)}
          aria-label="Report period"
        >
          <option value="latest">Latest weekly report</option>
          <option value="season">Season to date</option>
          {data.weeks
            .slice()
            .reverse()
            .map((w) => (
              <option key={w.week} value={w.week}>
                Week {w.week}
                {w.week === data.current ? " · live" : ""}
              </option>
            ))}
        </select>
      </div>
      <p>
        {r.rows.length} graded PvP · {r.pending} pending · {r.excluded} excluded
      </p>
      {r.rows.length === 0 ? (
        <p>
          No graded lines yet for this period. Check the season totals or a
          different week.
        </p>
      ) : (
        <>
          <div className="gm-metrics">
            {[
              [
                "Favorites ATS",
                [r.favorites, r.dogs, r.push].join("–"),
                "Wins · losses · pushes",
              ],
              [
                "Underdogs ATS",
                [r.dogs, r.favorites, r.push].join("–"),
                favCount - r.straight + " outright upsets",
              ],
              ["Model miss", points(r.error), "Average points off"],
              [
                "Posted miss",
                points(r.approvedError),
                "Same " + r.sample + " games",
              ],
            ].map(([k, v, s]) => (
              <div key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
                <small>{s}</small>
              </div>
            ))}
          </div>
          <p>
            Posted favorites won {r.straight} of {favCount} outright. {r.even}{" "}
            pick’em games are excluded from favorite and underdog records.
          </p>
          {r.sample ? (
            <p>
              The model called {r.right} of {r.calls} non-pick’em winners and
              came within 3 points of the final margin in {r.within} of{" "}
              {r.sample} games.
            </p>
          ) : (
            <p>No original projections were saved for these games.</p>
          )}
          <details>
            <summary>How to read this report</summary>
            <p>
              Against the spread (ATS) uses the line the commissioner approved.
              A push means the final margin matched the spread. Average miss
              compares the original model and posted spread to the final margin,
              using only games with both prices. Lower is better. Older weeks
              reflect the model in use then.
            </p>
          </details>
          <h3>Game by game</h3>
          <div className="gm-scroll">
            <table>
              <thead>
                <tr>
                  <th>Final</th>
                  <th>Model</th>
                  <th>Posted</th>
                  <th>Cover</th>
                  <th>Model miss</th>
                </tr>
              </thead>
              <tbody>
                {r.rows
                  .slice()
                  .sort((a, b) => b.week - a.week)
                  .map((g) => (
                    <tr key={[g.week, g.away, g.home].join("/")}>
                      <td>
                        {week == null && <small>Week {g.week}</small>}
                        {g.away} {g.a} · {g.home} {g.h}
                      </td>
                      <td>{line(g.model, g.away, g.home)}</td>
                      <td>{line(g.posted, g.away, g.home)}</td>
                      <td>{g.cover}</td>
                      <td>{points(g.miss)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <h3>Team trends</h3>
          <p>
            Positive numbers mean a team beat its projected margin. Trends are
            highlighted after three games.
          </p>
          {hi && (
            <p>
              <strong>Above projections</strong> · {hi.school} {diff(hi.delta)}{" "}
              points per game
            </p>
          )}
          {lo && (
            <p>
              <strong>Below projections</strong> · {lo.school} {diff(lo.delta)}{" "}
              points per game
            </p>
          )}
          <div className="gm-scroll">
            <table>
              <thead>
                <tr>
                  <th>School</th>
                  <th>ATS</th>
                  <th>Model games</th>
                  <th>Avg. vs model</th>
                </tr>
              </thead>
              <tbody>
                {r.trends.map((t) => (
                  <tr key={t.school}>
                    <td>{t.school}</td>
                    <td>
                      {t.wins}–{t.losses}–{t.pushes}
                    </td>
                    <td>{t.sample}</td>
                    <td
                      className={
                        t.sample < 3
                          ? ""
                          : t.delta! > 0
                            ? "gm-up"
                            : t.delta! < 0
                              ? "gm-down"
                              : ""
                      }
                    >
                      {diff(t.delta)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
