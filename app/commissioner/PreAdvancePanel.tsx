"use client";
import { AdvanceFilm } from "../film-vault/Vault";
import "../film-vault/film.css";
import { useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import type { PreAdvance } from "@/lib/preAdvance";
import type { WeekReview } from "@/lib/weekPrep";
import type { SeasonData } from "@/lib/season";

type Snapshot = NonNullable<SeasonData["lastWeekReview"]>;
const stamp = (s: string) =>
  new Date(s).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
    timeZoneName: "short",
  });
function Breakdown({
  s,
}: {
  s: Pick<Snapshot, "coverage" | "games" | "people">;
}) {
  return (
    <>
      <details>
        <summary>Final scores &amp; grading</summary>
        {s.games.map((g, i) => (
          <div className="pc-row" key={i}>
            <b>
              {g.away} at {g.home}
            </b>
            <span>
              {g.final || "Awaiting final"} · {g.market || g.kind}
            </span>
          </div>
        ))}
      </details>
      <details>
        <summary>Team check-ins &amp; ratings</summary>
        {s.people.map((p, i) => (
          <div className="pc-row" key={i}>
            <b>
              {p.team} · {p.ovr ?? "—"} OVR
            </b>
            <span>{p.game}</span>
            <strong className={p.hold || !p.rta ? "pc-warn" : "pc-ok"}>
              {[p.rta, p.hold].filter(Boolean).join(" · ") || "Waiting"}
            </strong>
          </div>
        ))}
      </details>
      <details open>
        <summary>Dynasty data coverage</summary>
        {s.coverage.map((f) => (
          <div key={f.title} className="pc-row">
            <b>{f.title}</b>
            <span className={f.value ? "" : "pc-warn"}>
              {f.value ?? "Unavailable · retry sync"}
            </span>
          </div>
        ))}
      </details>
    </>
  );
}
function Lines({ week, lines }: { week: number; lines: string[] }) {
  return (
    <div className="pc-lines">
      <Link href={"/markets?view=model&week=" + week}>
        Week {week} model report ↗
      </Link>
      {lines.length ? (
        <p>{lines.join(" · ")}</p>
      ) : (
        <p>No graded PvP lines for this week yet.</p>
      )}
    </div>
  );
}
export function PriorWeek({
  previous: p,
}: {
  previous: NonNullable<WeekReview["previous"]>;
}) {
  const s = p.checkpoint;
  return (
    <div className="pc-week">
      <div className="wp-tag">Before approval · Week {p.week}</div>
      {p.pending.length > 0 && (
        <p className="wp-alert">
          Resolve ungraded lines before opening the new week. Automatic grading
          follows the active week. {p.pending.join(", ")}
        </p>
      )}
      {s ? (
        <details>
          <summary>
            {s.complete ? "Saved check" : "Review saved check"} ·{" "}
            {stamp(s.syncedAt)} · {s.finals}/{s.games.length} finals · {s.ready}
            /{s.total} ready
          </summary>
          <Breakdown s={s} />
        </details>
      ) : (
        <p>
          No pre-advance snapshot. Check prior finals and pending tickets before
          approval.
        </p>
      )}
      <Lines week={p.week} lines={p.lines} />
    </div>
  );
}

export function PreAdvancePanel({
  busy,
  onBusy,
}: {
  busy: boolean;
  onBusy: (value: boolean) => void;
}) {
  const [data, set] = useState<PreAdvance>();
  const [error, warn] = useState("");
  const [loading, wait] = useState(false);
  async function run() {
    if (
      busy ||
      !window.confirm(
        "Run Pre-Advance Check? This saves current scores, ratings and eligible in-game check-ins. It won’t advance the week or post to Discord.",
      )
    )
      return;
    onBusy(true);
    wait(true);
    warn("");
    set(undefined);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw Error("Sign in with the commissioner account.");
      const r = await fetch("/api/genesis/week", {
        method: "PUT",
        cache: "no-store",
        headers: {
          authorization: "Bearer " + session.access_token,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "syncCurrent" }),
      });
      const result = await r.json();
      if (!r.ok)
        throw Error(
          result.error ||
            "The week could not be verified. Retry before advancing.",
        );
      set(result);
    } catch (e) {
      warn(
        e instanceof Error ? e.message : "Sync failed. Retry before advancing.",
      );
    } finally {
      wait(false);
      onBusy(false);
    }
  }
  return (
    <div className="pc-week" id="pre-advance">
      <div className="wp-tag">Step 1 · Before the console advance</div>
      <div className="wp-head">
        <div>
          <h2>Review the current week</h2>
          <p>
            Run after the last game syncs. Save current scores, ratings and
            eligible in-game check-ins. This won’t advance the week or post to
            Discord.
          </p>
        </div>
        <button
          className="wp-main wp-check"
          type="button"
          disabled={busy}
          onClick={run}
        >
          {loading ? "Checking Dynasty…" : "Pre-Advance Check"}
        </button>
      </div>
      <AdvanceFilm busy={busy} checked={!!data && !loading} />
      <Link href="/markets?view=model">Weekly model reports →</Link>
      {error && (
        <p role="alert" className="wp-alert">
          {error}
        </p>
      )}
      {data && (
        <div className="pc-review">
          <strong
            role="status"
            className={data.complete && !data.partial ? "pc-ok" : "pc-warn"}
          >
            {data.label} ·{" "}
            {!data.saved
              ? "Sync paused"
              : !data.complete
                ? "Review before advancing"
                : data.partial
                  ? "Games complete · some data pending"
                  : "Ready for console advance"}
          </strong>
          <p>
            Dynasty sync · {stamp(data.syncedAt)}
            {data.saved
              ? " · Saved · " + data.added + " new check-ins"
              : " · No changes saved"}
          </p>
          <div className="pc-stats">
            <b>
              {data.ready}/{data.total} ready
            </b>
            <b>
              {data.finals}/{data.games.length} finals
            </b>
            <b>{data.graded} graded</b>
            <b>{data.pending} pending</b>
          </div>
          {data.alerts.map((a, i) => (
            <p className="pc-warn" key={i}>
              {a}
            </p>
          ))}
          {data.partial && (
            <p>
              Check data coverage below. Retry after the next Dynasty sync for
              missing ratings, stats or awards.
            </p>
          )}
          <Breakdown s={data} />
          <Lines week={data.stage - 1} lines={data.lines} />
          <p>
            Once you’ve reviewed the results, advance on the console. Then choose <b>Post Advance Check</b>{" "}
            below.
          </p>
        </div>
      )}
    </div>
  );
}
