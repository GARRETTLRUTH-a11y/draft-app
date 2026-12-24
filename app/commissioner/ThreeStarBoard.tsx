"use client";
import { useMemo, useState } from "react";
import { threeStars } from "@/lib/threeStars";
import type { Scout } from "@/lib/scoutModel";
import type { WarData } from "@/lib/warRoom";
import "./threeStars.css";

export default function ThreeStarBoard({
  rows,
  data,
  race,
  scout,
}: {
  rows: Scout[];
  data: WarData;
  race: (id: number) => void;
  scout: (id: number) => void;
}) {
  const current = useMemo(() => threeStars(rows, data), [rows, data]);
  const [saved, showSaved] = useState(false);
  const report = saved && data.threeSnapshot ? data.threeSnapshot : current;
  if (!report || !current) return null;
  return (
    <section
      className="wt"
      aria-label="Weekly three-star scouting recommendations"
    >
      <div className="wt-head">
        <div>
          <small>
            {report.year} · {report.label} · Baylor
          </small>
          <h3>Top 10 three-stars to scout</h3>
        </div>
        <div className="wt-actions">
          <button
            type="button"
            aria-pressed={!saved}
            onClick={() => showSaved(false)}
          >
            Current
          </button>
          <button
            type="button"
            aria-pressed={saved}
            disabled={!data.threeSnapshot}
            onClick={() => showSaved(true)}
          >
            Saved list
          </button>
        </div>
      </div>
      <p>
        {report.pool} reachable · {report.pipelines} in confirmed or possible
        pipelines
        {report.needs.length > 0 &&
          " · Short at " +
            report.needs.map((n) => n.pos + " (" + n.gap + ")").join(", ")}
      </p>
      <p>
        {!data.threeSnapshot
          ? "Live preview while the weekly report syncs."
          : saved
            ? "First complete sync this week. Open a card to check the current race."
            : "Updates with your scouting notes and each refresh."}{" "}
        Tap a name for the breakdown.
      </p>
      {report.picks.length === 0 && (
        <p>No eligible unscouted three-stars in this feed.</p>
      )}
      {report.picks.map((p, i) => {
        const player = rows.find((r) => r.id === p.id && r.name === p.name);
        const userCount =
          p.users == null
            ? "User teams unknown"
            : p.users === 0
              ? "No user rivals listed"
              : p.users + " user rival" + (p.users === 1 ? "" : "s");
        return (
          <details key={(saved ? "saved" : "live") + p.id} className="wt-row">
            <summary>
              <span className="wt-num">{i + 1}</span>
              <span className="wt-name">
                <strong>{p.name}</strong> · {p.pos} {p.rank ? "#" + p.rank : ""}
                <span>
                  {[[p.home, p.state].filter(Boolean).join(", "), p.fit]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className="wt-why">
                {p.reason}
                <span>{p.race}</span>
              </span>
              <span className="wt-price">
                {p.ask == null ? "NIL unknown" : p.ask + " NIL"}
                <span>{userCount}</span>
              </span>
            </summary>
            <div className="wt-body">
              <div className="wt-grid">
                <div>
                  <b>Why Baylor</b>
                  <p>{p.team}</p>
                  <p>{p.price}</p>
                  <p>{p.deal}</p>
                </div>
                <div>
                  <b>Competition · {p.stage}</b>
                  <p>
                    {p.pressure}. {p.offer}
                  </p>
                  <p>
                    {p.schools.length
                      ? "Total influence · " +
                        p.schools
                          .map(
                            (s) =>
                              (s.name || "Unknown") +
                              " " +
                              (s.influence ?? "—"),
                          )
                          .join(" · ")
                      : "No schools reported."}
                  </p>
                  <p>
                    {p.movement
                      ? p.movement.active === 0
                        ? "Listed rivals gained no influence since last week."
                        : p.movement.active +
                          " rival" +
                          (p.movement.active === 1 ? "" : "s") +
                          " gained influence since last week. Largest gain +" +
                          p.movement.peak +
                          "."
                      : "No comparable prior week. Activity is unknown."}
                  </p>
                </div>
                <div>
                  <b>Scout first · {p.archetype || p.pos}</b>
                  <p>
                    {[
                      p.height > 0
                        ? Math.floor(p.height / 12) +
                          "′" +
                          (p.height % 12) +
                          "″"
                        : "",
                      p.weight > 0 ? p.weight + " lb" : "",
                      p.positionRank > 0
                        ? "#" + p.positionRank + " " + p.pos
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p>{p.focus}.</p>
                  {p.flags.length > 0 && <p>{p.flags.join(" · ")}</p>}
                  {p.compare && (
                    <p>Compare with {p.compare} at the same archetype.</p>
                  )}
                  <p>
                    Talent {p.talent} · Acquisition {p.acquisition} · Value{" "}
                    {p.value}
                  </p>
                </div>
              </div>
              {player ? (
                <div className="wt-actions">
                  <button type="button" onClick={() => scout(p.id)}>
                    Scouting card
                  </button>
                  <button type="button" onClick={() => race(p.id)}>
                    Current race
                  </button>
                </div>
              ) : (
                <p>No longer on the current board.</p>
              )}
            </div>
          </details>
        );
      })}
      {report.protect.length > 0 && (
        <div className="wt-protect">
          <b>Protect these leads</b>
          <p>
            {report.protect
              .map(
                (p) =>
                  p.name + " (" + p.pos + ") +" + p.lead + " over " + p.rival,
              )
              .join(" · ")}
          </p>
        </div>
      )}
      <details className="wt-note">
        <summary>How the shortlist works</summary>
        <p>
          Up to ten reachable high school three-stars. Pipeline fits with
          reported rival totals come first, including unconfirmed regions. The
          order weighs competing coaches, influence, verified offers, roster
          gaps, NIL, grades and scouting clues. Each pick lowers the priority of
          others at that position.
        </p>
        <p>
          Scouting results, Baylor offers marked on a card, likely dealbreaker
          misses and leads of 100 or more come off the list. The scores are
          estimates and can be affected by unreliable weekly gains. The
          shortlist compares totals across weeks when possible. Verify pipeline,
          offers and gem status in-game.
        </p>
      </details>
    </section>
  );
}
