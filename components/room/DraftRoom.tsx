"use client";
import { useEffect, useState } from "react";
import { Team } from "@/components/hub/Sections";
import { CompactDraftBoard } from "@/components/CompactDraftBoard";
import { buildTiers, groupItemsByConference } from "@/lib/draftBoard";
import {
  CFB_ITEMS,
  CONFERENCE_ORDER,
  CONFERENCE_TIERS,
  TIER_ORDER,
} from "@/lib/cfbTeams";
import type { Props } from "./Room";
function Clock({ deadline }: { deadline: number }) {
  const [seconds, update] = useState(0);
  useEffect(() => {
    const tick = () =>
      update(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  return (
    <span className="op-warn">
      {seconds
        ? Math.floor(seconds / 60) + "m " + (seconds % 60) + "s"
        : "Time expired · review missed pick"}
    </span>
  );
}
export function DraftRoom({ d, run }: Props) {
  const b = d.board;
  const [seconds, set] = useState("300");
  const [q, search] = useState("");
  const [limit, cap] = useState("5");
  const current = b.order[b.selected.length];
  const pool = b.pool
    .map(
      (name, i) =>
        CFB_ITEMS.find((item) => item.name === name) ?? {
          name,
          category: "Other",
          description: "",
          id: 1000 + i,
          prestige: null,
        },
    )
    .filter(
      (t) =>
        t.name.toLowerCase().includes(q.toLowerCase().trim()) &&
        (Number(limit) === 5 ||
          (t.prestige != null && t.prestige <= Number(limit))),
    );
  const tiers = buildTiers(
    groupItemsByConference(pool, [], CONFERENCE_ORDER).groups,
    CONFERENCE_TIERS,
    TIER_ORDER,
  );
  return (
    <>
      <section>
        <div className="op-row">
          <div>
            <div className="gh-kicker">{b.source}</div>
            <h2>{b.title}</h2>
          </div>
          <strong>
            {b.selected.length} / {b.order.length} picks
          </strong>
        </div>
        <p>
          {d.original.source === "Season roster"
            ? "Original draft unavailable. Showing your current roster."
            : "Original selections are preserved alongside the current roster. A redraft uses this season’s coaches."}
        </p>
        <details>
          <summary>New season draft</summary>
          <div className="op-row op-tools">
            <label>
              Pick clock
              <select value={seconds} onChange={(e) => set(e.target.value)}>
                {[0, 60, 120, 300, 600, 1800, 3600, 14400, 43200, 86400].map(
                  (s) => (
                    <option key={s} value={s}>
                      {s
                        ? s >= 3600
                          ? s / 3600 + " hours"
                          : s / 60 + " minutes"
                        : "No clock"}
                    </option>
                  ),
                )}
              </select>
            </label>
            <button
              className="op-primary"
              onClick={() =>
                run(
                  { action: "newDraft", value: seconds },
                  "Start a fresh " +
                    d.coaches.length +
                    "-coach draft? This replaces only the working draft. Current check-ins, teams and saved picks stay intact.",
                )
              }
            >
              Start new draft
            </button>
          </div>
        </details>
        {d.original.source === "Original draft" && (
          <details>
            <summary>
              Original order &amp; selections · {d.original.selected.length}
            </summary>
            {d.original.order.map((p, i) => (
              <div className="op-list op-row" key={p.id}>
                <b>
                  {i + 1}. {p.name}
                </b>
                {d.original.selected[i] || "—"}
              </div>
            ))}
          </details>
        )}
        {d.workingDraft && (
          <button
            onClick={() =>
              run(
                { action: "draftReset" },
                "Restore a fresh copy of the original board?",
              )
            }
          >
            Restore original board
          </button>
        )}
      </section>
      <div className="op-split op-draft">
        <section>
          <div className="op-row">
            <h2>{current ? "On the clock" : "Draft results"}</h2>
            {b.deadline && <Clock deadline={b.deadline} />}
          </div>
          {current && (
            <>
              <h3>
                #{b.selected.length + 1} · {current.name}
              </h3>
              <div className="op-row">
                <button
                  className="op-primary"
                  onClick={() => run({ action: "pause" })}
                >
                  {b.paused ? "Resume draft" : "Pause draft"}
                </button>
                <button
                  disabled={b.paused}
                  onClick={() =>
                    run(
                      { action: "skip" },
                      "Move " +
                        current.name +
                        " back one selection? A third miss moves the coach to the end.",
                    )
                  }
                >
                  Missed pick
                </button>
              </div>
            </>
          )}
          {!b.selected.length && b.paused && (
            <button
              onClick={() =>
                run(
                  { action: "lottery" },
                  "Draw the order using the ticket counts below?",
                )
              }
            >
              Run weighted lottery
            </button>
          )}
          {b.selected.length > 0 &&
            !b.sealed &&
            b.source !== "Season roster" && (
              <button
                onClick={() =>
                  run(
                    { action: "undo" },
                    "Return the most recent team to the draft pool?",
                  )
                }
              >
                Undo last pick
              </button>
            )}
          {!current && !b.sealed && (
            <button
              className="op-primary"
              onClick={() =>
                run(
                  { action: "stageRoster" },
                  "Create a separate " +
                    (d.season + 1) +
                    " preseason check-in roster from these selections? The current league roster stays intact.",
                )
              }
            >
              Create preseason roster →
            </button>
          )}
          {d.staged && (
            <>
              <p className="op-ok">
                {d.season + 1} preseason · {d.staged.length} assignments staged
              </p>
              <button
                className="op-primary"
                onClick={() =>
                  run(
                    { action: "switchSeason" },
                    "Open the drafted roster in a separate preview season? The active league stays unchanged.",
                  )
                }
              >
                Open drafted season →
              </button>
              <button
                onClick={() =>
                  run(
                    { action: "unseal" },
                    "Reopen the draft and discard the staged preseason edits?",
                  )
                }
              >
                Reopen board
              </button>
            </>
          )}
          {b.order.map((p, i) => (
            <div className="op-list op-row" key={p.id}>
              <div>
                <b>
                  {i + 1}. {p.name}
                </b>
                {p.missed > 0 && <small>{p.missed} missed</small>}
              </div>
              {b.selected[i] ? (
                <Team name={b.selected[i]} />
              ) : !b.selected.length && b.paused ? (
                <form
                  className="op-ticket"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run({
                      action: "tickets",
                      value:
                        i + "/" + new FormData(e.currentTarget).get("tickets"),
                    });
                  }}
                >
                  <input
                    aria-label={p.name + " lottery tickets"}
                    name="tickets"
                    type="number"
                    min={1}
                    max={999}
                    defaultValue={p.tickets}
                  />
                  <button>Save</button>
                </form>
              ) : (
                <small>
                  {i === b.selected.length ? "Up next" : p.tickets + " tickets"}
                </small>
              )}
            </div>
          ))}
        </section>
        <section>
          <h2>CFB draft board</h2>
          <div className="op-row op-tools">
            <input
              type="search"
              aria-label="Team search"
              placeholder="Search schools"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Maximum prestige"
              value={limit}
              onChange={(e) => cap(e.target.value)}
            >
              {[5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1].map((n) => (
                <option key={n} value={n}>
                  {n === 5 ? "All schools" : "≤ " + n + " stars"}
                </option>
              ))}
            </select>
          </div>
          {current && b.paused && (
            <p>
              Review ticket counts and order, then resume to make selections.
            </p>
          )}
          <div className="op-board">
            <CompactDraftBoard
              tiers={tiers}
              getStatus={(t) =>
                b.selected.includes(t.name)
                  ? {
                      variant: "taken",
                      badge: b.order[b.selected.indexOf(t.name)]?.name,
                    }
                  : { variant: "available" }
              }
              isClickable={(t) =>
                !!current && !b.paused && !b.selected.includes(t.name)
              }
              onSelect={(t) =>
                run(
                  { action: "select", value: t.name },
                  "Draft " + t.name + " for " + current?.name + "?",
                )
              }
            />
          </div>
        </section>
      </div>
    </>
  );
}
