"use client";
import { useState } from "react";
import type { Rehearsal } from "@/lib/weekRehearsal";
import { submit, when, type Props } from "./Room";
import {
  destinations,
  weekButtons,
  kickoffButton,
  pickButton,
  kickoffInstant,
  payloads,
  zones,
} from "@/lib/discordCards";
import type { Input } from "@/lib/roomConsole";
import { MarketGrid, confirmation } from "./Markets";
import { GENESIS_STARTING_BANKROLL } from "@/lib/sportsbook";
import "./bot.css";
export function Bot({ d, run }: Props) {
  const [key, choose] = useState<keyof typeof d.bot>("summary");
  const [time, at] = useState("19:00");
  const [copied, copy] = useState("");
  return (
    <div className="op-split">
      <div>
        <CoachControls d={d} run={run} />
        <Outbox d={d} run={run} />
      </div>
      <div>
        <RehearsalPanel key={d.revision} d={d} />
        <section>
          <h2>Message drafts</h2>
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
        </section>
        <Roles d={d} run={run} />
        <section>
          {" "}
          <h2>Reminder schedule</h2>
          {d.staging ? (
            <p>Scheduling is limited to the current league.</p>
          ) : (
            <>
              <p>
                The scheduled preview checks every 30 minutes. Due reminders go
                to the outbox only.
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
    </div>
  );
}
function CoachControls({ d, run }: Props) {
  const [id, set] = useState(d.coaches[0]?.id);
  const [date, request] = useState("");
  const [local, pickTime] = useState("");
  const [zone, switchZone] = useState("ET");
  const [stake, bet] = useState("25");
  const coach = d.coaches.find((c) => c.id === id);
  const [ready, extension] = weekButtons(d.season, d.stage)[0];
  const action = (control: string, extra: Partial<Input> = {}) => ({
    action: "discord",
    player: id,
    control,
    ...extra,
  });
  const time = kickoffInstant(local, zone);
  const amount = Number(stake);
  const open = d.lines.filter((m) => m.status === "open");
  return (
    <section className="mg gd-controls">
      <div className="op-row">
        <h2>Discord bot</h2>
        <span className="op-warn">Sending disabled</span>
      </div>
      <p>
        Rehearse as a coach. Changes stay in this preview. Picks use a test
        balance.
      </p>
      <div className="gd-head">
        <span className="gd-trophy" aria-hidden="true" />
        <div>
          <b>Genesis Dynasty</b>
          <small>
            {d.label} · {d.ready}/{d.coaches.length} ready
          </small>
        </div>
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
      </div>
      <div className="op-row">
        <h3>/rta</h3>
        <a href="#weekly">Season page →</a>
      </div>
      <div className="op-row">
        <button
          className="op-primary"
          disabled={!coach || coach.rta}
          onClick={() =>
            run(
              action(ready.custom_id),
              "Test a Discord check-in for " + coach?.team + "?",
            )
          }
        >
          {coach?.rta ? "Checked in" : ready.label}
        </button>
        <span>
          {coach?.ea
            ? "EA ready"
            : coach?.ea === false
              ? "EA waiting"
              : "EA unavailable"}
        </span>
      </div>
      {!coach?.ready && (
        <div className="op-row op-tools">
          <input
            type="date"
            aria-label="Requested date"
            value={date}
            onChange={(e) => request(e.target.value)}
          />
          <button
            disabled={!date || !!(coach?.ext && coach.ext.status !== "denied")}
            onClick={() =>
              run(
                action(extension.custom_id, { value: date }),
                "Request an extension for " +
                  coach?.team +
                  " until " +
                  date +
                  "?",
              )
            }
          >
            {coach?.ext?.status === "pending"
              ? "Request pending"
              : extension.label}
          </button>
        </div>
      )}
      <div className="op-row gd-heading">
        <h3>/kickoff &amp; /lines</h3>
        <a href="#lines">Manage lines →</a>
      </div>
      {d.proposed.map((g) => (
        <article key={g.away}>
          <small>Proposed · {g.display}</small>
          <div className="op-row">
            <b>
              {g.away} at {g.home}
            </b>
            <button
              onClick={() =>
                run(
                  { action: "open", away: g.away, home: g.home },
                  "Confirm " +
                    g.display +
                    " and create an unsent thread for " +
                    g.away +
                    " at " +
                    g.home +
                    "?",
                )
              }
            >
              Create thread
            </button>
          </div>
        </article>
      ))}
      {!open.length && !d.proposed.length && (
        <p>
          No open threads this week.{" "}
          <a href="#lines">Create a preview matchup →</a>
        </p>
      )}
      {open.map((m) => {
        const participant = !!coach && [m.away, m.home].includes(coach.team);
        const canSchedule =
          participant && m.marketLine && (!m.kickoff || !m.votes.length);
        const account = d.ledger.find(
          (r) => r.simulated && r.testCoach === coach?.id,
        );
        const mine = m.votes
          .filter((v) => v.account === account?.key)
          .map((v) => v.price);
        return (
          <article key={m.key}>
            <small>
              #{m.away.toLowerCase()}-at-{m.home.toLowerCase()} · {m.display}
            </small>
            <h3>
              {m.away} at {m.home}
            </h3>
            <b>{m.kickoff ? when(m.kickoff) : "Kickoff TBD"}</b>
            {!m.marketLine ? (
              <p>Waiting for a verified matchup.</p>
            ) : canSchedule ? (
              <div className="gd-time">
                <label>
                  Local kickoff
                  <input
                    type="datetime-local"
                    value={local}
                    onChange={(e) => pickTime(e.target.value)}
                  />
                </label>
                <label>
                  Zone
                  <select
                    value={zone}
                    onChange={(e) => switchZone(e.target.value)}
                  >
                    {Object.keys(zones).map((z) => (
                      <option key={z}>{z}</option>
                    ))}
                  </select>
                </label>
                <button
                  disabled={!time}
                  onClick={() =>
                    run(
                      action(kickoffButton(d.season, d.stage, m).custom_id, {
                        value: local,
                        zone,
                      }),
                      "Set kickoff for " +
                        m.away +
                        " at " +
                        m.home +
                        " to " +
                        when(time) +
                        "? Picks close at kickoff.",
                    )
                  }
                >
                  {m.kickoff ? "Reschedule" : "Set kickoff"}
                </button>
                {local && !time && (
                  <p role="alert">
                    Choose a different time to avoid a daylight saving
                    transition.
                  </p>
                )}
              </div>
            ) : !m.kickoff ? (
              <p>Select either team’s coach to set kickoff.</p>
            ) : participant ? (
              <p>Tickets are in. Only a commissioner can reschedule.</p>
            ) : null}
            {m.kickoff &&
              m.marketLine &&
              (d.paused ? (
                <p>New picks paused.</p>
              ) : (
                <>
                  <div className="mg-stake">
                    <label>
                      Test stake
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={stake}
                        onChange={(e) => bet(e.target.value)}
                      />
                    </label>
                    <span>
                      {account?.available ?? GENESIS_STARTING_BANKROLL} credits
                      available
                    </span>
                  </div>
                  <MarketGrid
                    line={m}
                    amount={amount}
                    mine={mine}
                    locked={
                      !Number.isSafeInteger(amount) ||
                      amount < 1 ||
                      amount > (account?.available ?? GENESIS_STARTING_BANKROLL)
                    }
                    choose={(o) =>
                      run(
                        action(pickButton(d.season, d.stage, m, o).custom_id, {
                          stake: amount,
                        }),
                        confirmation(o, m, amount),
                      )
                    }
                  />
                </>
              ))}
          </article>
        );
      })}
    </section>
  );
}
function Roles({ d, run }: Props) {
  const [value, set] = useState("");
  const missing = d.coaches.filter((c) => d.unmapped.includes(c.team));
  const [team, choose] = useState("");
  const coach = missing.find((c) => c.team === team) ?? missing[0];
  return (
    <section>
      <h2>School roles</h2>
      <p>
        {d.roleCount}/{d.coaches.length} mapped · Mentions disabled
      </p>
      {coach && (
        <>
          <label>
            Missing school
            <select value={coach.team} onChange={(e) => choose(e.target.value)}>
              {missing.map((c) => (
                <option key={c.id}>{c.team}</option>
              ))}
            </select>
          </label>
          <label>
            Discord role ID
            <input
              value={value}
              inputMode="numeric"
              onChange={(e) => set(e.target.value.trim())}
            />
          </label>
          <button
            disabled={!/^[1-9]\d{15,19}$/.test(value)}
            onClick={() => {
              run(
                { action: "role", player: coach.id, value },
                "Map " +
                  coach.team +
                  " in the preview? This ID cannot be verified offline.",
              );
              set("");
            }}
          >
            Save preview role
          </button>
        </>
      )}
      {d.coaches
        .filter((c) => d.previewRoles?.[c.team])
        .map((c) => (
          <div key={c.id} className="op-row">
            <span>
              {c.team}
              <small>Preview only</small>
            </span>
            <button
              onClick={() => run({ action: "role", player: c.id, value: "" })}
            >
              Remove
            </button>
          </div>
        ))}
    </section>
  );
}
function Outbox({ d }: Props) {
  const [filter, show] = useState("All");
  const list = d.messages.filter(
    (m) =>
      filter === "All" ||
      m.channel === filter ||
      (filter === "results" && ["Result", "Score correction"].includes(m.name)),
  );
  return (
    <section>
      <h2>Unsent outbox · {d.messages.length}</h2>
      <p>
        These are preview destinations. No channels, threads or pings are
        created in Discord.
      </p>
      <div className="op-chips">
        {["All", ...destinations].map((k) => (
          <button key={k} aria-pressed={filter === k} onClick={() => show(k)}>
            {k}
          </button>
        ))}
      </div>
      {!list.length && <p>No messages in this view yet.</p>}
      {list.map((m, i) => (
        <details key={[m.time, m.name, i].join("-")}>
          <summary>
            <span>
              <small>
                #{m.channel ?? "archive"} {m.thread && " / " + m.thread}
              </small>
              {m.name}
            </span>
            <small>{when(m.time)}</small>
          </summary>
          <pre>{m.text}</pre>
          {m.teams?.length ? (
            <small>
              {m.teams
                .map((t) =>
                  d.unmapped.includes(t) ? t + " (role missing)" : t,
                )
                .join(" · ")}
            </small>
          ) : null}
          {m.controls?.map((row, j) => (
            <div className="gd-row" key={j}>
              {row.map((b) => (
                <span key={b.custom_id}>{b.label}</span>
              ))}
            </div>
          ))}
          <details>
            <summary>Discord payload</summary>
            <pre>{JSON.stringify(payloads(m), null, 2)}</pre>
          </details>
        </details>
      ))}
    </section>
  );
}
function RehearsalPanel({ d }: Pick<Props, "d">) {
  const [result, set] = useState<{
    report: Rehearsal | null;
    roster: { team: string; linked: boolean; approved: boolean }[];
    configured: boolean;
  } | null>(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const r = result?.report;
  const missing = result?.roster.filter((x) => !x.linked) ?? [];
  return (
    <section>
      <h2>Week rehearsal</h2>
      <p>
        Test {d.label} on a temporary copy. Simulate cleared holds, kickoffs,
        check-ins, scores and advancement. Nothing is saved or sent.
      </p>
      <button
        className="op-primary"
        disabled={busy || d.staging}
        onClick={async () => {
          wait(true);
          fail("");
          set(null);
          try {
            set(await submit(d, { action: "rehearse" }));
          } catch (e) {
            fail((e as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        {busy ? "Checking…" : "Run rehearsal"}
      </button>
      {error && <p role="alert">{error}</p>}
      {result && (
        <div aria-live="polite">
          <h3 className={r?.passed ? "op-ok" : "op-warn"}>
            {r?.passed
              ? "Rehearsal passed"
              : r
                ? "Review incomplete steps"
                : "Waiting for a current sync"}
          </h3>
          {r && (
            <>
              <p>
                {r.ready}/{r.teams} ready · {r.threads} threads · {r.tickets}{" "}
                tickets graded
              </p>
              <p>
                {r.simulated} simulated finals ·{" "}
                {r.rollover ? "Week reset verified" : "Week reset pending"}
              </p>
              <details>
                <summary>Rehearsal log</summary>
                <pre>{r.steps.join("\n")}</pre>
              </details>
            </>
          )}
          <h3>Discord access</h3>
          <p>
            {result.configured
              ? "Test settings present"
              : "Test server setup pending"}{" "}
            · {result.roster.filter((x) => x.approved).length}/
            {result.roster.length} approved
          </p>
          {missing.length > 0 && (
            <p className="op-warn">
              Verify Discord links for {missing.map((x) => x.team).join(", ")}.
            </p>
          )}
          {d.unmapped.length > 0 && (
            <p>Missing roles · {d.unmapped.join(", ")}</p>
          )}
          <details>
            <summary>Coach checklist</summary>
            {result.roster.map((c) => (
              <div key={c.team} className="op-list op-row">
                <b>{c.team}</b>
                <small>
                  {c.approved
                    ? "Approved"
                    : c.linked
                      ? "Needs approval"
                      : "Check link"}
                </small>
              </div>
            ))}
          </details>
          <a href="/coach">Review coach access →</a>
        </div>
      )}
    </section>
  );
}
