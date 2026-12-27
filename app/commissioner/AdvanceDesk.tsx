"use client";
import { advancePolicy } from "@/lib/advancePolicy";
import { useState } from "react";
import { advancePlan, type AdvancePlan } from "@/lib/advancePlan";
import { AdvancePlanFields } from "./AdvancePlanFields";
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
  action: Pick<RtaInput, "action" | "time" | "id" | "plan">,
) => Promise<boolean>;
function ChangePlan({
  room,
  busy,
  run,
}: {
  room: SeasonData;
  busy: boolean;
  run: Run;
}) {
  const [editing, show] = useState(false);
  const [plan, edit] = useState<AdvancePlan>({});
  const [now, check] = useState(() => Date.now());
  const [confirmed, confirm] = useState(false);
  const result = advancePlan(plan, now);
  if (!editing)
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          const existing = room.advanceWindow;
          const stamp = Date.now();
          const valid =
            existing?.exactAt && Date.parse(existing.exactAt) > stamp;
          edit(
            valid
              ? {
                  startAt: existing.startsAt || existing.exactAt,
                  endAt: existing.startsAt ? existing.exactAt : undefined,
                }
              : { deadline: existing?.customText || "" },
          );
          check(stamp);
          confirm(false);
          show(true);
        }}
      >
        Change advance time
      </button>
    );
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const stamp = Date.now();
        check(stamp);
        if (busy || !confirmed || !advancePlan(plan, stamp).window) return;
        if (await run({ action: "change", plan })) show(false);
      }}
    >
      <fieldset disabled={busy}>
        <AdvancePlanFields
          input={plan}
          changing
          edit={(next) => {
            edit({ ...plan, ...next });
            check(Date.now());
            confirm(false);
          }}
          dirty={false}
          update={() => {}}
          window={result.window}
          error={result.error}
        />
        <label className="ad-confirm">
          <input
            type="checkbox"
            disabled={!result.window}
            checked={confirmed}
            onChange={(e) => confirm(e.target.checked)}
          />
          Confirm this plan for #advance-time
        </label>
      </fieldset>
      <div className="ad-actions">
        <button
          type="submit"
          className="ad-approve"
          disabled={busy || !confirmed || !result.window}
        >
          Save &amp; Update Board
        </button>
        <button type="button" disabled={busy} onClick={() => show(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
function ExtensionControl({
  request,
  busy,
  run,
  room,
}: {
  request: ExtensionRequest;
  busy: boolean;
  run: Run;
  room: SeasonData;
}) {
  const [editing, show] = useState(false);
  const [value, setValue] = useState("");
  const [error, warn] = useState("");
  const current = room.advanceWindow?.exactAt;
  const label = "Approve extension";
  function edit() {
    const start = request.expectedPlayAt
      ? Date.parse(request.expectedPlayAt)
      : 0;
    const end = current ? Date.parse(current) : 0;
    setValue(localInput(Math.max(Date.now(), start, end) + 3600000));
    warn("");
    show(true);
  }
  if (!editing)
    return (
      <button
        type="button"
        className="ad-approve"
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
              "Approve this request and move" +
                " the entire league’s advance to " +
                localLabel(time) +
                "? This will post to Discord.",
            )
          )
            return;
          if (
            await run({
              action: "grant",
              time,
              id: request.id,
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
        · Allow time to finish the game.
      </small>
      {error && <p role="alert">{error}</p>}
      <div className="ad-actions">
        <button type="submit" className="ad-approve" disabled={busy || !value}>
          Approve &amp; notify Discord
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
              <ExtensionControl room={room} request={r} busy={busy} run={run} />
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
      <p>
        Changing the advance time updates the weekly board in place. Repost
        Advance Time sends a separate reminder.
      </p>
      <div className="ad-grid">
        <article>
          <h3>{summary.waiting.length} left to RTA</h3>
          <p>{summary.waiting.join(", ") || "No teams waiting"}</p>
          <small>
            {feed
              ? "Website, Discord and game check-ins"
              : "Website and Discord only · Checking game sync when you refresh"}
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
                  "Refresh the weekly board in #advance-time? Genesis will check in-game status and create a board only if none exists.",
                )
              )
                void run({ action: "status" });
            }}
          >
            Refresh Discord Board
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
            <ChangePlan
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
      <p>{advancePolicy}</p>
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
