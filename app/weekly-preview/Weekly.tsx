"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import type { WeeklyView, Fixture } from "@/lib/weeklyPreview";
import type { Background } from "@/lib/weeklyHistory";

type Result = WeeklyView & { checkedAt: string; background: Background | null };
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

  const active = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);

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
  return (
    <>
      <div className="gw-toolbar gw-poll" aria-live="polite">
        <div>
          <b>
            {busy
              ? "Checking the league…"
              : result
                ? "Checked " + timestamp(result.checkedAt)
                : "Weekly review paused"}
          </b>
          <p>Refreshes every 5 minutes while visible</p>
        </div>
        <button className="gh-btn" disabled={busy} onClick={refresh}>
          Refresh
        </button>
      </div>
      {error && <section role="alert">{error}</section>}
      {result && (
        <Board
          key={result.review.week.year + "-" + result.review.week.stage}
          result={result}
          busy={busy}
        />
      )}
    </>
  );
}

function Board({ result, busy }: { result: Result; busy: boolean }) {
  const { summary, details: d, review, background: bg, checkedAt } = result;
  const week = review.week;
  const [filter, setFilter] = useState("All");
  const [slate, setSlate] = useState("Remaining");
  const [draft, setDraft] = useState<keyof typeof d.drafts>("reminder");
  const [copied, setCopied] = useState("");
  const [failed, setFailed] = useState(false);
  const text = d.drafts[draft];
  const chosen =
    slate === "Previous"
      ? d.recap
      : d.games.filter((g) =>
          slate === "Remaining"
            ? !g.final
            : slate === "Finals"
              ? g.final
              : g.kind === "PvP",
        );
  const priority = (r: (typeof d.coaches)[number]) =>
    r.waiting ? 0 : r.note ? 1 : r.eligible ? 2 : 3;
  const coaches = d.coaches
    .filter(
      (r) =>
        filter === "All" ||
        (filter === "Waiting"
          ? r.waiting
          : filter === "Review"
            ? r.note
            : filter === "Updates"
              ? r.changed
              : r.roomReady || r.eligible),
    )
    .sort((a, b) => priority(a) - priority(b) || a.team.localeCompare(b.team));
  const age = Math.max(
    0,
    Math.floor((Date.parse(checkedAt) - Date.parse(week.syncedAt)) / 60000),
  );
  const elapsed =
    age >= 60 ? Math.floor(age / 60) + "h " + (age % 60) + "m" : age + "m";
  const ready = summary.ready + summary.additions;
  const bgMatches =
    bg && bg.latest.year === week.year && bg.latest.stage === week.stage;
  const ago = bg
    ? Math.floor(
        (Date.parse(checkedAt) - Date.parse(bg.latest.checkedAt)) / 60000,
      )
    : 0;
  const displayName = d.ahead ? d.roomLabel + " → " + week.label : week.label;
  const tabs = {
    reminder: "Reminder",
    announcement: "Advance",
    results: "Results",
    recap: "Week " + (week.stage - 2) + " recap",
  };
  return (
    <>
      <section className="gw-board">
        <div className="gh-kicker">
          {week.year} season · {d.ahead ? "Advance detected" : "Same week"}
        </div>
        <h2>{displayName}</h2>
        {d.ahead ? (
          <p>
            Dynasty has advanced. The room is still on {d.roomLabel}. This
            preview starts {week.label} with fresh check-ins and leaves previous
            extensions behind.
          </p>
        ) : (
          <p>
            {ready} projected ready · {summary.ready} already in the room ·{" "}
            {summary.additions} new from EA
          </p>
        )}
        <div className="gw-meter" aria-hidden="true">
          <div
            style={{
              width: (100 * ready) / Math.max(d.coaches.length, 1) + "%",
            }}
          />
        </div>
        <div className="gw-counts">
          {[
            [
              ready + " / " + d.coaches.length,
              d.ahead ? "Ready in preview" : "Projected ready",
            ],
            [summary.waiting, "Waiting"],
            [summary.holds, "Manual review"],
            [d.remaining, "Games left"],
          ].map(([n, label]) => (
            <div key={label}>
              <strong>{n}</strong>
              {label}
            </div>
          ))}
        </div>
        {d.advance && <p>Advance window · {d.advance}</p>}
        {d.readyToReview && (
          <p className="gw-good">
            All confirmed games and check-ins are complete. Review before
            advancing.
          </p>
        )}
      </section>
      <div className="gw-feed">
        <p className={age >= 60 ? "gw-warning" : ""}>
          Dynasty synced {elapsed} ago · {timestamp(week.syncedAt)}
        </p>
        {age >= 60 && (
          <p>
            Changes since that sync may be missing. Refreshing here checks the
            latest saved Dynasty data.
          </p>
        )}
        {bg && (
          <p className={ago > 60 ? "gw-warning" : ""}>
            Last successful background check · {timestamp(bg.latest.checkedAt)}
            {ago > 60 ? " · Delayed" : ""}
          </p>
        )}
        {bgMatches && bg?.transition && (
          <p>
            Week {bg.transition.from - 1} → {week.label} detected{" "}
            {timestamp(bg.transition.at)}
          </p>
        )}
        {bgMatches && bg?.prior && (
          <p>
            Since {timestamp(bg.prior.checkedAt)} · Ready {bg.prior.ready} →{" "}
            {ready} · Finals {bg.prior.finals} → {summary.finals}
          </p>
        )}
        {review.warnings.map((w) => (
          <p key={w} className="gw-warning">
            {w}
          </p>
        ))}
        {d.issues.map((item, i) => (
          <p key={i}>
            {item.game} · {item.reason}
          </p>
        ))}
      </div>
      <div className="gw-columns">
        <div>
          <section className="gw-discord">
            <div className="gh-kicker">Discord · Draft only</div>
            <h2>League messages</h2>
            <div className="gw-toggle">
              {(Object.keys(tabs) as (keyof typeof tabs)[])
                .filter((k) => k !== "recap" || d.recap.length > 0)
                .map((k) => (
                  <button
                    key={k}
                    disabled={k === "results" && !summary.finals}
                    aria-pressed={draft === k}
                    onClick={() => {
                      setDraft(k);
                      setFailed(false);
                      setCopied("");
                    }}
                  >
                    {tabs[k]}
                  </button>
                ))}
            </div>
            <div className="gw-draft">
              {text.replace(/<t:\d+:R>/g, elapsed + " ago")}
            </div>
            <button
              className="gh-btn"
              disabled={
                busy || !text || (draft === "results" && !summary.finals)
              }
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text);
                  setCopied(text);
                  setFailed(false);
                } catch {
                  setFailed(true);
                }
              }}
            >
              {copied === text ? "Copied ✓" : "Copy draft"}
            </button>
            <p role="status">
              {failed
                ? "Select the message to copy manually."
                : "No automatic posts or mentions."}
            </p>
          </section>
          <section>
            <h2>Game tracker</h2>
            <p>
              {review.week.games.length} PvP ·{" "}
              {d.games.length - review.week.games.length} CPU · {summary.finals}{" "}
              final
            </p>
            <div className="gw-toggle">
              {[
                "Remaining",
                "PvP",
                "Finals",
                ...(week.stage > 1 ? ["Previous"] : []),
              ].map((k) => (
                <button
                  key={k}
                  aria-pressed={slate === k}
                  onClick={() => setSlate(k)}
                >
                  {k === "Previous" ? "Week " + (week.stage - 2) : k}
                </button>
              ))}
            </div>
            {slate === "Previous" && (
              <p>Confirmed finals from Week {week.stage - 2}</p>
            )}
            {!chosen.length && (
              <p className="gw-empty">
                {slate === "Remaining"
                  ? "No confirmed games remaining."
                  : slate === "PvP"
                    ? "No confirmed PvP matchups."
                    : "No confirmed finals yet."}
              </p>
            )}
            {chosen.map((g) => (
              <GameLine key={g.away + "-" + g.home} game={g} />
            ))}
          </section>
        </div>
        <section className="gw-roster">
          <h2>Coach check-ins</h2>
          <p>
            {d.matched} matched · {d.eaReady} EA ready · {d.ratings} team
            ratings
          </p>
          <div className="gw-toggle">
            {["All", "Waiting", "Review", "Ready", "Updates"].map((k) => (
              <button
                key={k}
                aria-pressed={filter === k}
                onClick={() => setFilter(k)}
              >
                {k === "Updates" ? "Ratings (" + d.changed + ")" : k}
              </button>
            ))}
          </div>
          <p>
            {filter === "Updates"
              ? "New or changed ratings compared with RTA. "
              : ""}
            Overall / offense / defense
          </p>
          {!coaches.length && (
            <p className="gw-empty">No coaches in this group.</p>
          )}
          {coaches.map((r) => (
            <div key={r.id} className="gw-item">
              <div>
                <b>{r.team || "Unassigned"}</b>
                <p>{r.name}</p>
                <p>{r.game}</p>
              </div>
              <div>
                <b className={r.note || r.waiting ? "gw-warning" : "gw-good"}>
                  {r.note ||
                    (r.roomReady
                      ? "Room ready"
                      : r.eligible
                        ? "EA ready"
                        : "Waiting")}
                </b>
                {r.ratings && (
                  <p className="gw-rating">{r.ratings.join(" / ")}</p>
                )}
                {r.changed && r.ratings && (
                  <p>
                    {r.previousOverall != null &&
                    r.previousOverall !== r.ratings[0]
                      ? "OVR " + r.previousOverall + " → " + r.ratings[0]
                      : "New ratings"}
                  </p>
                )}
                {r.roomReady && r.eaReady === false && <p>EA pending</p>}
                {r.note && r.eaReady !== null && (
                  <p>{r.eaReady ? "EA ready" : "EA pending"}</p>
                )}
              </div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
function GameLine({ game: g }: { game: Fixture }) {
  return (
    <div className="gw-item">
      <div>
        <b>
          {g.away} at {g.home}
        </b>
        <p>{g.kind}</p>
      </div>
      <div>
        {g.final ? (
          <>
            <b className="gw-good">{g.final}</b>
            <p>Final</p>
          </>
        ) : (
          <p>Unplayed</p>
        )}
      </div>
    </div>
  );
}
