"use client";
import { useState } from "react";
import { when, type Props } from "./Room";
export function Bot({ d, run }: Props) {
  const [key, choose] = useState<keyof typeof d.bot>("summary");
  const [id, set] = useState(d.coaches[0]?.id);
  const [date, request] = useState("");
  const [time, at] = useState("19:00");
  const [copied, copy] = useState("");
  const coach = d.coaches.find((c) => c.id === id);
  return (
    <div className="op-split">
      <div>
        <section>
          <div className="op-row">
            <h2>Discord bot</h2>
            <span className="op-warn">Sending disabled</span>
          </div>
          <p>
            Preview the bot’s season messages. The buttons below run against the
            preview room.
          </p>
          <div className="op-chips">
            {(Object.keys(d.bot) as (keyof typeof d.bot)[]).map(
              (k) =>
                d.bot[k] && (
                  <button
                    key={k}
                    aria-pressed={k === key}
                    onClick={() => {
                      choose(k);
                      copy("");
                    }}
                  >
                    {k}
                  </button>
                ),
            )}
          </div>
          <pre>{d.bot[key]}</pre>
          <div className="op-row">
            <button onClick={() => run({ action: "queue", value: key })}>
              Queue preview
            </button>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(d.bot[key]);
                  copy("Copied ✓");
                } catch {
                  copy("Select text to copy");
                }
              }}
            >
              {copied || "Copy text"}
            </button>
          </div>
          <div className="op-inset">
            <h3>Test coach buttons</h3>
            <select
              aria-label="Discord coach"
              value={id}
              onChange={(e) => set(Number(e.target.value))}
            >
              {d.coaches.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.team} · {c.name}
                </option>
              ))}
            </select>
            <div className="op-row">
              <button
                className="op-primary"
                disabled={!coach || coach.rta}
                onClick={() =>
                  run(
                    { action: "discordReady", player: id },
                    "Test a Discord check-in for " + coach?.team + "?",
                  )
                }
              >
                {coach?.rta ? "Checked in" : "I’m ready"}
              </button>
              <a href="#weekly">Season page →</a>
              <a href="#lines">Create PvP thread →</a>
            </div>
            <div className="op-row op-tools">
              <input
                type="date"
                aria-label="Requested date"
                value={date}
                onChange={(e) => request(e.target.value)}
              />
              <button
                disabled={!date || coach?.ready}
                onClick={() =>
                  run({ action: "request", player: id, value: date })
                }
              >
                Request extension
              </button>
            </div>
          </div>
          <p>
            {d.roleCount}/{d.coaches.length} school roles mapped.{" "}
            {d.unmapped.length ? "Check " + d.unmapped.join(", ") + "." : ""}
          </p>
          <a href="/commissioner">
            Recruiting, sportsbook &amp; newsroom drafts →
          </a>
        </section>
        <section>
          <h2>Unsent outbox · {d.messages.length}</h2>
          {!d.messages.length && (
            <p>
              Preview messages appear here after a check-in, advance, pick or
              bot action.
            </p>
          )}
          {d.messages.map((m, i) => (
            <details key={i}>
              <summary>
                {m.name}
                <small>{when(m.time)}</small>
              </summary>
              <pre>{m.text}</pre>
            </details>
          ))}
        </section>
      </div>
      <section>
        <h2>Reminder schedule</h2>
        {d.staging ? (
          <p>Scheduling is limited to the current league.</p>
        ) : (
          <>
            <p>
              The scheduled preview checks every 30 minutes. Due reminders go to
              the outbox only.
            </p>
            <label>
              Daily · Eastern time
              <input
                type="time"
                value={time}
                onChange={(e) => at(e.target.value)}
              />
            </label>
            <button
              className="op-primary"
              disabled={!time}
              onClick={() => run({ action: "schedule", value: time })}
            >
              Add reminder
            </button>
            {d.reminders.map((r, i) => (
              <div className="op-list op-row" key={i}>
                <b>
                  {r.time} ET
                  <small>
                    {r.date ||
                      (r.days.length === 7
                        ? "Daily"
                        : r.days
                            .map(
                              (x) =>
                                [
                                  "Sun",
                                  "Mon",
                                  "Tue",
                                  "Wed",
                                  "Thu",
                                  "Fri",
                                  "Sat",
                                ][x],
                            )
                            .join(" "))}
                  </small>
                </b>
                <button
                  onClick={() => run({ action: "toggle", value: String(i) })}
                >
                  {r.enabled ? "Pause" : "Resume"}
                </button>
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
