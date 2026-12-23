"use client";
import { useState } from "react";
import type { MemberWeek } from "@/lib/memberWeek";
import {
  deadline,
  localInput,
  expected,
  groups,
  localLabel,
  timeValue,
  type RtaInput,
} from "@/lib/rtaActions";
import {
  formatWeekLabel,
  type SeasonData,
  type ExtensionRequest,
} from "@/lib/season";
import "./advanceDesk.css";
type Run = (
  action: Pick<RtaInput, "action" | "time" | "id">,
) => Promise<boolean>;
function TimeControl({
  request,
  busy,
  run,
  room,
}: {
  request?: ExtensionRequest;
  busy: boolean;
  run: Run;
  room: SeasonData;
}) {
  const [editing, show] = useState(false);
  const [value, setValue] = useState("");
  const [error, warn] = useState("");
  const current = room.advanceWindow?.exactAt;
  const label = request ? "Approve extension" : "Change advance time";
  function edit() {
    const start = request?.expectedPlayAt
      ? Date.parse(request.expectedPlayAt)
      : 0;
    const end = current ? Date.parse(current) : 0;
    setValue(
      request
        ? localInput(Math.max(Date.now(), start, end) + 3600000)
        : end > Date.now()
          ? localInput(end)
          : "",
    );
    warn("");
    show(true);
  }
  if (!editing)
    return (
      <button
        type="button"
        className={request ? "ad-approve" : ""}
        disabled={busy}
        onClick={edit}
      >
        {label}
      </button>
    );
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const time = timeValue(value);
          if (Date.parse(time) <= Date.now())
            throw Error("Choose a time in the future.");
          if (
            !window.confirm(
              (request ? "Approve this request and move" : "Move") +
                " the entire league’s advance to " +
                localLabel(time) +
                "? This will post to Discord.",
            )
          )
            return;
          if (
            await run({
              action: request ? "grant" : "change",
              time,
              id: request?.id,
            })
          )
            show(false);
        } catch (e) {
          warn(e instanceof Error ? e.message : "Check the date and time.");
        }
      }}
    >
      <label>
        New league advance · your local time
        <input
          type="datetime-local"
          step={60}
          required
          value={value}
          disabled={busy}
          onChange={(e) => {
            warn("");
            setValue(e.target.value);
          }}
        />
      </label>
      <small>
        {value && Number.isFinite(Date.parse(value))
          ? localLabel(new Date(value).toISOString())
          : "Choose the date and time."}
        {request ? " · Allow time to finish the game." : ""}
      </small>
      {error && <p role="alert">{error}</p>}
      <div className="ad-actions">
        <button type="submit" className="ad-approve" disabled={busy || !value}>
          {request ? "Approve & notify Discord" : "Save & post to Discord"}
        </button>
        <button type="button" disabled={busy} onClick={() => show(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
export function AdvanceDesk({
  room,
  feed,
  busy,
  run,
}: {
  room: SeasonData;
  feed?: MemberWeek;
  busy: boolean;
  run: Run;
}) {
  const ready = room.players
    .filter((p) => p.team && feed?.readyTeams.includes(p.team))
    .map((p) => p.id);
  const summary = groups(room, ready);
  const pending = room.extensionRequests.filter(
    (r) => r.week === room.currentWeek && r.status === "pending",
  );
  const resolved = room.extensionRequests.filter(
    (r) => r.week === room.currentWeek && r.status !== "pending",
  );
  const card = (r: ExtensionRequest) => {
    const p = room.players.find((p) => p.id === r.playerId);
    const name = p?.team || p?.name || "Former coach";
    return (
      <article key={r.id} className="ad-request">
        <div className="ad-meta">
          <strong>
            {name}
            {p?.team ? " · " + p.name : ""}
          </strong>
          <b>
            {r.status === "granted"
              ? "Approved"
              : r.status === "pending"
                ? "Pending"
                : "Denied"}
          </b>
        </div>
        <p>{r.reason || "No reason provided."}</p>
        <p>
          {r.expectedPlayAt ? "Expected play" : "Requested through"} ·{" "}
          <strong>{expected(r)}</strong>
        </p>
        {r.grantedUntil && <p>Approved until · {localLabel(r.grantedUntil)}</p>}
        <div className="ad-actions">
          {r.status === "pending" && (
            <>
              <TimeControl room={room} request={r} busy={busy} run={run} />
              <button
                className="ad-deny"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Deny " +
                        name +
                        "’s request and notify Discord? The league advance stays unchanged.",
                    )
                  )
                    void run({ action: "deny", id: r.id });
                }}
              >
                Deny
              </button>
            </>
          )}
          <button
            disabled={busy}
            className="ad-text"
            onClick={() => {
              if (
                window.confirm(
                  "Repost this " +
                    (r.status === "pending" ? "request" : "decision") +
                    " for " +
                    name +
                    " to Discord?",
                )
              )
                void run({ action: "resend", id: r.id });
            }}
          >
            Retry notice
          </button>
        </div>
      </article>
    );
  };
  return (
    <section className="ad-desk" aria-label="Discord and extensions">
      <div className="gh-kicker">
        Commissioner · {room.seasonYear} ·{" "}
        {room.periodLabel || formatWeekLabel(room.currentWeek)}
      </div>
      <h2>Advance &amp; Discord</h2>
      <p>Check-ins and timing updates go to #advance-time. Changing the time here also posts the update.</p>
      <div className="ad-grid">
        <article>
          <h3>{summary.waiting.length} left to RTA</h3>
          <p>{summary.waiting.join(", ") || "No teams waiting"}</p>
          <small>
            {feed
              ? "Website, Discord and game check-ins"
              : "Website and Discord only · Checking game sync when you post"}
          </small>
          <small>
            {summary.ready.length} checked in · {summary.away.length} away ·{" "}
            {summary.silent.length} no response · {summary.cpu.length} CPU
          </small>
          <button
            disabled={busy}
            className="ad-post"
            onClick={() => {
              if (
                window.confirm(
                  "Post the full team status and advance time to Discord? Genesis will check the current in-game status before posting.",
                )
              )
                void run({ action: "status" });
            }}
          >
            Post RTA status to Discord
          </button>
        </article>
        <article>
          <h3>Next advance</h3>
          <p>{deadline(room)}</p>
          <div className="ad-actions">
            <button
              disabled={busy || !room.advanceWindow}
              onClick={() => {
                if (
                  window.confirm(
                    "Repost the current advance to Discord?\n" + deadline(room),
                  )
                )
                  void run({ action: "repost" });
              }}
            >
              Repost advance time
            </button>
            <TimeControl
              key={JSON.stringify(room.advanceWindow)}
              room={room}
              busy={busy}
              run={run}
            />
          </div>
        </article>
      </div>
      <div className="ad-meta">
        <h3>Extension requests</h3>
        <b>{pending.length} pending</b>
      </div>
      {pending.map(card)}
      {resolved.length > 0 && (
        <details>
          <summary>Decisions this week ({resolved.length})</summary>
          {resolved.map(card)}
        </details>
      )}
    </section>
  );
}
