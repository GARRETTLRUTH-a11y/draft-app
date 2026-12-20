"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import type { Review } from "@/lib/dynasty";
import type { weeklyReport } from "@/lib/weeklyReport";

type Result = {
  review: Review;
  summary: ReturnType<typeof weeklyReport>;
  checkedAt: string;
  details:{ahead:number;roomLabel:string};
  background: null | {latest:{
    checkedAt: string;
    year: number;
    stage: number;
    ready: number;
    finals: number;}
  };
};
function timestamp(date: string) {
  return new Date(date).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export function Weekly() {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [login, setLogin] = useState(false);
  const [busy, setBusy] = useState(true);
  const [copy, setCopy] = useState("");
  const active = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setCopy("");
    setError("");
    setLogin(false);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (controller.signal.aborted) return;
      if (!session) {
        setResult(null);
        setLogin(true);
        return;
      }
      const r = await fetch("/api/genesis/preview", {
        headers: { authorization: "Bearer " + session.access_token },
        cache: "no-store",
        signal: controller.signal,
      });
      const body = await r.json();
      if (controller.signal.aborted) return;
      if (r.status === 401) {
        setResult(null);
        setLogin(true);
        return;
      }
      if (!r.ok) {
        setResult(null);
        setError(body.error || "Could not verify this week.");
        return;
      }
      setResult(body);
    } catch {
      if (!controller.signal.aborted) {
        setResult(null);
        setError("Check your connection and retry.");
      }
    } finally {
      if (controller === active.current) {
        active.current = null;
        setBusy(false);
      }
    }
  }, []);
  useEffect(() => {
    function visible() {
      if (document.visibilityState === "visible") void refresh();
    }
    const first = setTimeout(refresh, 0);
    const timer = setInterval(visible, 300000);
    document.addEventListener("visibilitychange", visible);
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        active.current?.abort();
        active.current = null;
        setResult(null);
        setLogin(true);
        setBusy(false);
      }
    });
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", visible);
      active.current?.abort();
      active.current = null;
    };
  }, [refresh]);

  if (login)
    return (
      <section className="gw-setup">
        <h2>Commissioner sign-in</h2>
        <p>
          Use the account that owns the Genesis season room to see the league’s
          private data.
        </p>
        <Link className="gh-btn" href="/login?redirect=/weekly-preview">
          Sign in to review →
        </Link>
      </section>
    );
  const review = result?.review,
    week = review?.week,
    summary = result?.summary;
  const background = result?.background?.latest;
  return (
    <>
      <section className="gw-toolbar" aria-live="polite">
        <div>
          <b>
            {busy
              ? "Checking the league…"
              : result
                ? "Checked " + timestamp(result.checkedAt)
                : "Weekly review paused"}
          </b>
          <p>Refreshes every 5 minutes while open</p>
        </div>
        <button className="gh-btn" disabled={busy} onClick={refresh}>
          Refresh
        </button>
      </section>
      {error && <section role="alert">{error}</section>}
      {review && week && summary && (
        <>
          <div className="gh-kicker">
            {week.year} · {week.label} · EA sync {timestamp(week.syncedAt)}
          </div>
          {!!result?.details.ahead && <p className="gw-warning">Dynasty is ahead. The room remains on {result.details.roomLabel}. Check-ins start fresh here.</p>}
          <section className="gw-counts">
            {[
              [summary.ready + " / " + review.rows.length, "RTA check-ins"],
              ["+" + summary.additions, "New EA check-ins"],
              [summary.waiting, "Waiting"],
              [summary.holds, "Review manually"],
            ].map(([n, label]) => (
              <div key={label}>
                <strong>{n}</strong>
                {label}
              </div>
            ))}
          </section>
          {background && (
            <p>
              Last scheduled check · {timestamp(background.checkedAt)}{" "}
              {background.year === week.year && background.stage === week.stage
                ? " · " +
                  background.ready +
                  " projected ready · " +
                  background.finals +
                  " final"
                : " · Earlier period"}
            </p>
          )}
          {review.warnings.map((w) => (
            <p className="gw-warning" key={w}>
              {w}
            </p>
          ))}
          <div className="gw-columns">
            <section>
              <h2>Coach check-ins</h2>
              <p>Team ratings show overall, offense and defense.</p>
              {review.rows.map((row) => (
                <div className="gw-item" key={row.id}>
                  <div>
                    <b>{row.team || row.name}</b>
                    <p>
                      {row.name}
                      {row.ratings ? " · " + row.ratings.join(" / ") : ""}
                    </p>
                  </div>
                  <div>
                    <b className={row.eligible ? "gw-good" : ""}>
                      {row.note ||
                        (row.roomReady
                          ? "Ready in room"
                          : row.eligible
                            ? "New check-in"
                            : "Waiting")}
                    </b>
                    <p>
                      {row.eaReady === null
                        ? "Unmatched"
                        : row.eaReady
                          ? "EA ready"
                          : "EA pending"}
                    </p>
                  </div>
                </div>
              ))}
            </section>
            <div>
              <section>
                <h2>Head-to-head games</h2>
                <p>
                  {summary.finals} final · {summary.newLines} awaiting a line
                </p>
                {!week.games.length && (
                  <p>No matched head-to-head games this week.</p>
                )}
                {week.games.map((g) => (
                  <div className="gw-item" key={g.away + "-" + g.home}>
                    <b>
                      {g.away} at {g.home}
                    </b>
                    <span>
                      {g.final
                        ? g.final + " final"
                        : review.queue.some(
                              (q) => q.away === g.away && q.home === g.home,
                            )
                          ? "Needs line"
                          : "On board"}
                    </span>
                  </div>
                ))}
              </section>
              <section>
                <h2>Discord draft</h2>
                <p>
                  Includes eligible EA check-ins. Skips reminders for coaches on
                  hold.
                </p>
                <div className="gw-draft">{summary.draft}</div>
                <button
                  className="gh-btn"
                  disabled={busy}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(summary.draft);
                      setCopy("Copied");
                    } catch {
                      setCopy("Select the draft to copy manually");
                    }
                  }}
                >
                  Copy draft
                </button>{" "}
                <span role="status">{copy}</span>
              </section>
            </div>
          </div>
        </>
      )}
    </>
  );
}
