"use client";
import { useState } from "react";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { supabase } from "@/lib/supabaseClient";
import type {
  accountability,
  scheduleAudit,
  statusCheck,
} from "@/lib/leagueOps";
import type { Entry } from "@/lib/opsJournal";
import "./operations.css";

type Desk = Omit<ReturnType<typeof statusCheck>, "gameReady" | "autoIds"> & {
  year: number;
  stage: number;
  version: string;
  revision: number;
  apiVersion?: number;
  at?: string;
  canArchive: boolean;
  archives: string[] | null;
  bot: null | { events: boolean; endpoint: boolean };
  accounts: ReturnType<
    typeof import("@/lib/coachAccess").rosterLinkStatus
  > | null;
  lookup: boolean;
  linked: boolean;
  alarm: string;
  targets: string[];
  review: string;
  unlinked: string[];
  log: Entry[];
  people: ReturnType<typeof accountability>;
  schedule: ReturnType<typeof scheduleAudit> | null;
};
const endpoint = "/api/genesis/operations";
const local = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Unknown";
const hours = (n: number | null) =>
  n == null ? "—" : n < 60 ? n + "m" : (n / 60).toFixed(1) + "h";
export function Operations() {
  const {
    result: d,
    error,
    busy,
    refresh,
  } = useCommissionerFeed<Desk>(endpoint);
  const [pending, set] = useState(false),
    [message, show] = useState(""),
    [goal, change] = useState(4),
    [filter, search] = useState("");
  const locked = pending || busy || !!error;
  const armed = d?.alarm === "enabled";
  async function run(action: string, confirm: string, file?: string) {
    if (!d || locked || (!file && !window.confirm(confirm))) return;
    set(true);
    show("");
    try {
      const session = (await supabase.auth.getSession()).data.session;
      if (!session) throw Error();
      const res = await fetch(
        endpoint + (file ? "?file=" + encodeURIComponent(file) : ""),
        {
          method: file ? "GET" : "POST",
          cache: "no-store",
          headers: {
            authorization: "Bearer " + session.access_token,
            "Content-Type": "application/json",
          },
          body: file
            ? undefined
            : JSON.stringify({
                action,
                enabled: !armed,
                review: d.review,
                revision: d.revision,
                version: d.version,
                year: d.year,
                stage: d.stage,
                apiVersion: d.apiVersion,
              }),
        },
      );
      if (file && res.ok) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await res.blob());
        a.download = "Genesis-" + file;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        return;
      }
      const r = await res.json();
      show(r.message || r.error || "Check the connection and retry.");
    } catch {
      show(
        "Could not verify the action. Review the activity log before retrying.",
      );
    } finally {
      set(false);
      if (!file) void refresh();
    }
  }
  const summary = d?.summary;
  return (
    <section className="gen-ops">
      <header>
        <div>
          <small>Commissioner · {d?.year}</small>
          <h2>League operations</h2>
        </div>
        <button disabled={busy || pending} onClick={() => void refresh()}>
          {busy ? "Checking…" : "Refresh ↻"}
        </button>
      </header>
      {error && <p role="alert">{error} Refresh before using these tools.</p>}
      {d && (
        <>
          <article className={"go-brief " + (d.ready ? "go-ok" : "")}>
            <small>
              Advance assistant ·{" "}
              {d.advancedTo || summary?.label || "Sync required"}
            </small>
            <h3>
              {d.advancedTo
                ? "Console week detected"
                : d.ready
                  ? "Ready for your review"
                  : d.valid
                    ? "Before you advance"
                    : "Verify Dynasty sync"}
            </h3>
            {summary && (
              <div className="go-counts">
                <b>
                  {summary.ready}/{summary.total} ready
                </b>
                <b>
                  {summary.finals}/{summary.scheduled} finals
                </b>
                <b>
                  {d.issues.length} {d.issues.length === 1 ? "check" : "checks"}{" "}
                  open
                </b>
              </div>
            )}
            {d.issues.map((x) => (
              <p key={x}>{x}</p>
            ))}
            {!d.advancedTo && (
              <p>
                Run Pre-Advance Check before moving the league on your console.
                Then run Post Advance Check to watch for the new schedule.
              </p>
            )}
            <div className="go-actions">
              <a href="#weekly">
                {d.advancedTo
                  ? "Review " + d.advancedTo + " opener & lines →"
                  : "Weekly tools →"}
              </a>
              <a href="#rta">RTA</a>
              <a href="#rulings">Rulings</a>
            </div>
          </article>
          <article className="go-brief">
            <small>All coaches · Independent of RTA status</small>
            <h3>Website &amp; Discord links</h3>
            {!d.accounts ? (
              <p>Couldn’t verify accounts. Refresh to try again.</p>
            ) : (
              <>
                <div className="go-counts">
                  <b>
                    {
                      d.accounts.filter(
                        (r) => r.source !== "Check website claim",
                      ).length
                    }
                    /{d.accounts.length} website claims
                  </b>
                  <b>
                    {d.accounts.filter((r) => r.source === "Bot link").length}{" "}
                    bot links
                  </b>
                  <b>
                    {
                      d.accounts.filter((r) => r.source === "Discord sign-in")
                        .length
                    }{" "}
                    Discord sign-ins only
                  </b>
                </div>
                {d.accounts.every((r) => r.source === "Bot link") ? (
                  <p>All coaches have linked the bot.</p>
                ) : (
                  <>
                    <p>
                      Coaches without a bot link can run <strong>/link</strong>{" "}
                      in Discord while signed into their existing team account.
                    </p>
                    {d.accounts
                      .filter((r) => r.source !== "Bot link")
                      .map((r) => (
                        <p key={r.team}>
                          <strong>
                            {r.team} · {r.coach}
                          </strong>{" "}
                          —{" "}
                          {r.source === "Season only"
                            ? "Website only"
                            : r.source === "Discord sign-in"
                              ? "Discord sign-in only"
                              : r.source}
                        </p>
                      ))}
                  </>
                )}
              </>
            )}
          </article>
          <div className="go-grid">
            <article>
              <h3>Ready alert</h3>
              <p>
                Ping only the commissioner in the Discord RTA channel once this
                week clears every check. Verified every 10 minutes.
              </p>
              {d.alarm === "sent" ? (
                <b>Alert sent this week</b>
              ) : d.alarm === "sending" ? (
                <b>Delivery started. Verify in Discord.</b>
              ) : (
                <>
                  {!d.linked && (
                    <p>Verify your Discord account link to enable alerts.</p>
                  )}
                  {d.alarm === "check" && (
                    <p>
                      Previous delivery uncertain. Check Discord before enabling
                      again.
                    </p>
                  )}
                  <button
                    disabled={locked || (!d.linked && !armed)}
                    onClick={() =>
                      run(
                        "alarm",
                        armed
                          ? "Turn off this week’s alert?"
                          : "Allow a single commissioner mention in the league RTA channel when this week clears all checks?",
                      )
                    }
                  >
                    {armed
                      ? "Disable this week’s alert"
                      : "Enable this week’s alert"}
                  </button>
                </>
              )}
            </article>
            <article>
              <h3>Targeted reminder</h3>
              <p>
                {!d.valid
                  ? "Waiting for a fresh matching week."
                  : !d.lookup
                    ? "Cannot verify Discord accounts."
                    : d.targets.join(" · ") ||
                      "No eligible linked coaches waiting."}
              </p>
              {d.unlinked.length > 0 && (
                <p>
                  Skipped without a unique Discord link ·{" "}
                  {d.unlinked.join(", ")}
                </p>
              )}
              <p>
                Skips ready, away, CPU, no response, and pending or approved
                extensions.
              </p>
              <button
                disabled={locked || !d.targets.length}
                onClick={() =>
                  run(
                    "remind",
                    "Mention only these coaches in the Discord RTA channel? " +
                      d.targets.join(", "),
                  )
                }
              >
                {d.targets.length
                  ? "Remind " + d.targets.length + " in Discord"
                  : "No reminders due"}
              </button>
            </article>
          </div>
          <details open>
            <summary>League health</summary>
            <p>
              Dynasty · {d.valid ? "Verified" : "Check week or freshness"} ·
              Last sync {local(d.at)}
            </p>
            <p>
              Discord ·{" "}
              {d.bot
                ? "Connected · " +
                  (d.bot.events
                    ? "Message access on"
                    : "Check message access") +
                  " · " +
                  (d.bot.endpoint
                    ? "Bot endpoint verified"
                    : "Check bot endpoint")
                : "Cannot verify bot or channel"}
            </p>
            {d.log
              .filter((e) => e.failed)
              .slice(0, 4)
              .map((e, i) => (
                <p key={i}>
                  Unconfirmed at {local(e.at)} · {e.title}
                </p>
              ))}
            <p>
              Pending updates appear above. Check Discord before resending a
              previously unconfirmed post.
            </p>
          </details>
          <details>
            <summary>Coach accountability</summary>
            <p>
              Measured from the first verified check each week, in roughly
              10-minute intervals. Already-ready coaches have no timing sample.
              Late counts require an observed missed exact deadline. Response
              measures time to confirm a kickoff proposal. Disconnects count
              games involved and do not assign fault.
            </p>
            {!d.people.length ? (
              <p>Waiting for the first verified weekly check.</p>
            ) : (
              <div className="go-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Coach",
                        "Avg RTA",
                        "Late",
                        "Extensions",
                        "No response",
                        "Scheduled",
                        "Avg response",
                        "Disconnects",
                      ].map((t) => (
                        <th key={t}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {d.people.map((p) => (
                      <tr key={p.name}>
                        <th>
                          {p.team}
                          <span>
                            {p.name} · {p.weeks} wk
                          </span>
                        </th>
                        <td>
                          {hours(p.checkIn)}
                          <span>{p.samples} timed</span>
                        </td>
                        <td>{p.missed}</td>
                        <td>{p.extensions}</td>
                        <td>{p.silent}</td>
                        <td>
                          {p.scheduled}/{p.games}
                        </td>
                        <td>{hours(p.response)}</td>
                        <td>{p.disconnects}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </details>
          <details>
            <summary>Schedule audit</summary>
            <label>
              Target PvPs per school{" "}
              <select value={goal} onChange={(e) => change(+e.target.value)}>
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i}>{i + 1}</option>
                ))}
              </select>
            </label>
            <p>
              Regular season through Week 15, using listed home and away slots.
              Active user teams only. Off-target counts, repeat opponents and
              home/away gaps of two or more are flagged for review.
            </p>
            {!d.schedule?.length ? (
              <p>No verified schedule available.</p>
            ) : (
              d.schedule.map((s) => {
                const n = s.opponents.length;
                const warnings = [
                  n < goal ? goal - n + " short" : n > goal ? "Extra game" : "",
                  Math.abs(s.home - s.away) > 1 ? "Uneven split" : "",
                  s.repeats.length ? "Repeat · " + s.repeats.join(", ") : "",
                  s.conflicts.length
                    ? "Double booking · W" + s.conflicts.join(", W")
                    : "",
                ].filter(Boolean);
                return (
                  <div className="go-row" key={s.team}>
                    <strong>
                      {s.team} · {n} PvP · {s.home}H / {s.away}A
                    </strong>{" "}
                    <em>{warnings.join(" · ")}</em>
                    <p>
                      {s.opponents
                        .map((o) => "W" + o.week + " " + o.team)
                        .join("  /  ")}
                    </p>
                  </div>
                );
              })
            )}
          </details>
          <details>
            <summary>Season rollover</summary>
            <p>
              Save a private snapshot before changing seasons. Includes results,
              standings, titles, available awards, rulings, bets, recruiting
              classes and coaching changes. An in-progress snapshot can have
              missing awards and open lines. Saving keeps earlier copies and
              leaves the league untouched.
            </p>
            {!d.canArchive && <p>Sync the current season in Dynasty first.</p>}
            <button
              disabled={locked || !d.canArchive}
              onClick={() =>
                run(
                  "archive",
                  "Archive " +
                    d.year +
                    " as of the current sync? This will not advance or reset anything.",
                )
              }
            >
              Save {d.year} snapshot
            </button>
            <p>
              {d.archives === null
                ? "Archive unavailable"
                : !d.archives.length
                  ? "No snapshots saved."
                  : "Download a private JSON copy"}
            </p>
            {d.archives?.map((f) => (
              <button
                disabled={locked}
                key={f}
                onClick={() => run("download", "", f)}
              >
                ↓ {f.slice(0, 4)} ·{" "}
                {local(new Date(Number(f.slice(5, 18))).toISOString())}
              </button>
            ))}
          </details>
          <details>
            <summary>Commissioner activity · {d.log.length}</summary>
            <input
              type="search"
              aria-label="Filter activity"
              placeholder="Search by team or action"
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
            {d.log
              .filter((e) =>
                e.title.toLowerCase().includes(filter.toLowerCase()),
              )
              .map((e, i) => (
                <div className="go-row" key={i}>
                  <small>
                    {local(e.at)} · Week {e.stage - 1}
                  </small>
                  <p>{e.title}</p>
                </div>
              ))}
          </details>
        </>
      )}
      {(message || pending) && (
        <div className="go-notice" role="status">
          {pending ? "Verifying…" : message}
          <button
            aria-label="Dismiss"
            disabled={pending}
            onClick={() => show("")}
          >
            ×
          </button>
        </div>
      )}
    </section>
  );
}
