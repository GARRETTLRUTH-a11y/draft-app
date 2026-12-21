"use client";
import { WeekPrep } from "./WeekPrep";
import { LiveWeek } from "@/components/room/LiveWeek";
import type { LiveWeekInfo } from "@/lib/previewRoom";
import Link from "next/link";
import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import type {
  Overview as BaseOverview,
  Channel,
  Draft,
} from "@/lib/commissioner";
import type { Switch } from "@/lib/previewControls";

type Overview = BaseOverview & { live: LiveWeekInfo };
const endpoint = "/api/genesis/commissioner";
const stamp = (date: string | number) =>
  new Date(date).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
const jobs = [
  {
    key: "weekly",
    name: "Weekly readiness",
    detail:
      "Track changes in coach check-ins, unfinished games and week advances.",
  },
  {
    key: "newsroom",
    name: "Weekly newsroom",
    detail:
      "Prepare the power rankings, featured matchup, upset alerts and weekly recap for review.",
  },
  {
    key: "recruiting",
    name: "Recruiting alerts",
    detail:
      "Queue new commitments, flips, signings and transfers. Changes during a pause can appear when tracking resumes.",
  },
  {
    key: "sportsbook",
    name: "Sportsbook drafts",
    detail:
      "Prepare PvP lines and results for review. On-demand previews stay available.",
  },
  {
    key: "picks",
    name: "New preview picks",
    detail:
      "Accept simulated tickets and test timers. Existing tickets still grade during a pause.",
  },
] as const;

export function Commissioner() {
  const { result, busy, login, error, refresh } =
    useCommissionerFeed<Overview>(endpoint);
  if (login)
    return (
      <section className="gw-setup">
        <div className="gh-kicker">
          <i />
          Genesis Dynasty · Preview
        </div>
        <h1>
          Control <em>center</em>
        </h1>
        <p>
          Sign in with the account that owns the Genesis room to review the
          week, manage preview automations and prepare Discord updates.
        </p>
        <Link className="gh-btn" href="/login?redirect=/commissioner">
          Commissioner sign-in →
        </Link>
      </section>
    );
  if (!result)
    return (
      <section aria-live="polite">
        <h2>Commissioner control center</h2>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <Link href="/commissioner/launch" className="cc-link">
              Launch prep →
            </Link>
            <button className="gh-btn" onClick={refresh}>
              Try again
            </button>
          </>
        ) : (
          <p>Checking Genesis league data…</p>
        )}
      </section>
    );
  return (
    <Console key={result.season} data={result} refresh={refresh} busy={busy} />
  );
}
type Tab = "Overview" | "Automations" | "Discord drafts";
type Filter = Channel | "All";
function readReviewed(key: string) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(value))
      return new Set<string>(value.filter((v) => typeof v === "string"));
  } catch {}
  return new Set<string>();
}
function Console({
  data: d,
  busy,
  refresh,
}: {
  data: Overview;
  busy: boolean;
  refresh: () => Promise<Overview | undefined>;
}) {
  const key = "genesis:commissioner:reviewed:" + d.season;
  const [tab, setTab] = useState<Tab>("Overview");
  const [filter, setFilter] = useState<Filter>("All");
  const [saving, setSaving] = useState<Switch | null>(null);
  const [notice, setNotice] = useState("");
  const [reviewed, setReviewed] = useState(() => readReviewed(key));
  const [temporary, setTemporary] = useState(false);
  const [showReviewed, setShowReviewed] = useState(false);
  function mark(id: string) {
    const next = new Set(reviewed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setReviewed(next);
    try {
      localStorage.setItem(key, JSON.stringify([...next].slice(-500)));
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
  }
  const w = d.weekly.data,
    r = d.recruiting.data,
    n = d.newsroom.data,
    b = d.sportsbook.data;
  const pending = d.drafts.filter((a) => !reviewed.has(a.id));
  const active = d.pauses
    ? Object.values(d.pauses).filter((t) => t === 0).length
    : null;
  const visible = d.drafts.filter(
    (a) =>
      (filter === "All" || a.channel === filter) &&
      reviewed.has(a.id) === showReviewed,
  );
  const old = d.syncedAt && d.checkedAt - Date.parse(d.syncedAt) > 3600000;
  function go(name: Tab, group: Filter = "All") {
    setTab(name);
    setFilter(group);
    setShowReviewed(false);
    if (window.matchMedia("(max-width:780px)").matches)
      document.getElementById("cc-tabs")?.scrollIntoView({ block: "start" });
  }
  async function toggle(setting: Switch, name: string) {
    if (saving || busy || !d.pauses) return;
    const paused = !d.pauses[setting];
    setSaving(setting);
    setNotice("");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw Error();
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: {
          authorization: "Bearer " + session.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ setting, paused, season: d.season }),
        cache: "no-store",
      });
      const saved = await response.json();
      const latest = await refresh();
      if (
        !response.ok ||
        !latest?.pauses ||
        saved.setting !== setting ||
        latest.pauses[setting] !== saved.until
      )
        throw Error();
      setNotice(
        name +
          (paused ? " paused until " + stamp(saved.until) + "." : " resumed."),
      );
    } catch {
      setNotice("Unable to confirm this change. Refresh to check its status.");
    } finally {
      setSaving(null);
    }
  }
  return (
    <>
      <div className="cc-hero">
        <div className="gh-kicker">
          <i />
          Commissioner · {d.period || d.season}
        </div>
        <h1>
          Control <em>center</em>
        </h1>
        <div className="cc-safe">
          <span />
          Preview only · Room unchanged · Sending off
        </div>
      </div>
      <div className="cc-stats">
        {[
          [w ? w.ready + " / " + w.total : "—", "Projected ready"],
          [w?.waiting.length ?? "—", "Waiting"],
          [w?.holds.length ?? "—", "On hold"],
          [w?.remaining ?? "—", "Games left"],
        ].map(([n, label]) => (
          <div key={label}>
            <b>{n}</b>
            {label}
          </div>
        ))}
      </div>
      <div className="cc-sync">
        <div aria-live="polite">
          <strong>
            {busy ? "Refreshing…" : "Checked " + stamp(d.checkedAt)}
          </strong>
          <span className={old ? "gw-warning" : ""}>
            {" "}
            {d.syncedAt
              ? "Dynasty sync · " + stamp(d.syncedAt)
              : "Dynasty sync unavailable"}
          </span>
        </div>
        <button
          className="cc-btn"
          disabled={busy || !!saving}
          onClick={() => {
            setNotice("");
            void refresh();
          }}
        >
          Refresh ↻
        </button>
      </div>
      {tab === "Overview" && (
        <>
          <WeekPrep preview onSaved={refresh} />
          <details className="wp-original">
            <summary>Original RTA room and manual Discord checks</summary>
            <LiveWeek key={d.live?.heading} live={d.live} game={w?.label} />
          </details>
        </>
      )}
      <div className="cc-tabs" id="cc-tabs">
        <Link className="cc-link" href="/commissioner/launch">
          Launch prep →
        </Link>
        {(["Overview", "Automations", "Discord drafts"] as const).map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => go(t)}>
            {t}
            {t === "Discord drafts" && <b>{pending.length}</b>}
          </button>
        ))}
      </div>
      {tab === "Overview" && (
        <div className="cc-columns">
          <section className="cc-week">
            <div className="gh-row">
              <h2>Advance checklist</h2>
              <Link className="cc-link" href="/#weekly">
                Manage check-ins and advance →
              </Link>
              <Link className="cc-link" href="/weekly-preview">
                Weekly review →
              </Link>
            </div>
            {w ? (
              <>
                <div className="cc-state">
                  <b className={w.canReview ? "gw-good" : "gw-warning"}>
                    {w.canReview
                      ? "Ready for commissioner review"
                      : "Advance pending"}
                  </b>
                  <p>
                    {w.ahead
                      ? "Dynasty is on " +
                        w.label +
                        ". The room still shows " +
                        w.roomLabel +
                        ". This preview uses fresh check-ins for " +
                        w.label +
                        "."
                      : w.label +
                        " · " +
                        w.roomReady +
                        " ready in the room, " +
                        w.additions +
                        " additional check-ins from EA."}
                  </p>
                  {w.advance && <p>Advance window · {w.advance}</p>}
                  <div className="cc-track">
                    <div
                      style={{
                        width: (100 * w.ready) / Math.max(1, w.total) + "%",
                      }}
                    />
                  </div>
                  <small>
                    {w.ready} of {w.total} projected ready · {w.finals} of{" "}
                    {w.games} games final
                  </small>
                </div>
                <Checklist name="Waiting on coaches" rows={w.waiting} expand />
                <Checklist
                  name="Commissioner holds"
                  rows={w.holds.map((h) => h.team + " · " + h.reason)}
                  expand
                />
                <Checklist
                  name="Unconfirmed game or bye"
                  rows={w.unknown}
                  expand
                />
                <Checklist
                  name="Games remaining"
                  rows={w.pendingGames.map(
                    (g) => g.away + " at " + g.home + " · " + g.kind,
                  )}
                />
                {w.issues.length > 0 && (
                  <Checklist
                    name="Schedule issues"
                    rows={w.issues.map((i) => i.game + " · " + i.reason)}
                    expand
                  />
                )}
                {!w.verified && (
                  <p className="gw-warning">
                    Review school assignments and the schedule before advancing.
                  </p>
                )}
                {w.warnings
                  .filter((s) => !s.startsWith("No confirmed game or bye"))
                  .map((s) => (
                    <p className="gw-warning" key={s}>
                      {s}
                    </p>
                  ))}
                <button
                  className="gh-btn"
                  onClick={() => go("Discord drafts", "Weekly")}
                >
                  Review weekly drafts →
                </button>
                <p className="cc-note">
                  The commissioner advances in-game. Refresh reads the latest
                  saved Dynasty data.
                </p>
              </>
            ) : (
              <p role="alert">{d.weekly.error}</p>
            )}
          </section>
          <div className="cc-side">
            <section>
              <div className="gh-row">
                <h2>Automations</h2>
                <button className="cc-link" onClick={() => go("Automations")}>
                  Manage →
                </button>
              </div>
              <p>
                {active === null
                  ? "Settings unavailable"
                  : active + " of " + jobs.length + " enabled"}{" "}
                · {pending.length} drafts to review
              </p>
              <button className="cc-link" onClick={() => go("Discord drafts")}>
                Open Discord drafts →
              </button>
            </section>
            <section>
              <div className="gh-row">
                <h2>Newsroom</h2>
                <Link className="cc-link" href="/newsroom">
                  Rankings →
                </Link>
              </div>
              {n ? (
                <>
                  <p>
                    #1 {n.leader} · {n.upsets} ranked upsets this season
                  </p>
                  {(!n.fresh || n.provisional) && (
                    <p className="gw-warning">
                      {!n.fresh
                        ? "Waiting on a fresh sync."
                        : "Provisional rankings. Check the team records."}
                    </p>
                  )}
                  <button
                    className="cc-link"
                    onClick={() => go("Discord drafts", "Newsroom")}
                  >
                    Review newsroom drafts ({n.stories}) →
                  </button>
                </>
              ) : (
                <p role="alert">{d.newsroom.error}</p>
              )}
            </section>
            <section>
              <div className="gh-row">
                <h2>League history</h2>
                <Link className="cc-link" href="/history">
                  Record books →
                </Link>
              </div>
              <p>
                Coach records, head-to-head results, championship seasons and
                weekly rankings.
              </p>
              <Link className="cc-link" href="/legacy#hall">
                Manage Hall of Fame →
              </Link>
              {" · "}
              <Link className="cc-link" href="/legacy#titles">
                Review title credits →
              </Link>
            </section>
            <section>
              <div className="gh-row">
                <h2>Recruiting</h2>
                <Link className="cc-link" href="/recruiting">
                  Open board →
                </Link>
              </div>
              {r ? (
                <>
                  <p>
                    {r.commits} commitments · {r.battles} shared targets
                  </p>
                  <p>
                    {r.alerts} queued alerts across {r.schools} schools
                  </p>
                  {!r.fresh && (
                    <p className="gw-warning">
                      Waiting on a fresh recruiting sync.
                    </p>
                  )}
                  <button
                    className="cc-link"
                    onClick={() => go("Discord drafts", "Recruiting")}
                  >
                    Review recruiting drafts →
                  </button>
                </>
              ) : (
                <p role="alert">{d.recruiting.error}</p>
              )}
            </section>
            <section>
              <div className="gh-row">
                <h2>Sportsbook</h2>
                <Link className="cc-link" href="/#lines">
                  Generate &amp; confirm lines →
                </Link>
                <Link className="cc-link" href="/sportsbook">
                  Open lines →
                </Link>
              </div>
              {b ? (
                <>
                  <p>
                    {b.priced} priced · {b.games} PvP games · {b.finals} season
                    finals
                  </p>
                  {b.missing.length > 0 && (
                    <>
                      <strong className="cc-gold">Awaiting kickoff</strong>
                      {b.missing.map((m) => (
                        <p key={m}>{m}</p>
                      ))}
                    </>
                  )}
                  {b.review > 0 && (
                    <p className="gw-warning">{b.review} games need review.</p>
                  )}
                  {!b.fresh && (
                    <p className="gw-warning">
                      Markets paused until the next successful sync.
                    </p>
                  )}
                  <button
                    className="cc-link"
                    onClick={() => go("Discord drafts", "Sportsbook")}
                  >
                    Review sportsbook drafts →
                  </button>
                </>
              ) : (
                <p role="alert">{d.sportsbook.error}</p>
              )}
            </section>
          </div>
        </div>
      )}
      {tab === "Automations" && (
        <section className="cc-jobs">
          <h2>Preview controls</h2>
          <p>
            Scheduled checks run every 30 minutes. A pause lasts up to 24 hours
            in the preview cache and can end sooner if the cache clears. You can
            resume anytime. Manual previews still work.
          </p>
          {notice && (
            <p role="status" className="cc-gold">
              {notice}
            </p>
          )}
          {!d.pauses && (
            <p role="alert">Settings unavailable. Refresh to retry.</p>
          )}
          {jobs.map((j) => {
            const until = d.pauses?.[j.key];
            const last = j.key === "picks" ? null : d.last[j.key];
            const delayed =
              last && d.checkedAt - new Date(last).getTime() > 3600000;
            return (
              <div className="cc-job" key={j.key}>
                <div>
                  <h3>{j.name}</h3>
                  <p>{j.detail}</p>
                  {j.key !== "picks" && (
                    <small className={delayed && !until ? "gw-warning" : ""}>
                      {last
                        ? "Last successful check · " +
                          stamp(last) +
                          (delayed && !until ? " · Delayed" : "")
                        : "No successful background check recorded yet"}
                    </small>
                  )}
                  {!!until && (
                    <small className="gw-warning">
                      Paused until {stamp(until)}
                    </small>
                  )}
                </div>
                <button
                  className="cc-toggle"
                  role="switch"
                  aria-label={j.name}
                  aria-checked={until === 0}
                  disabled={!!saving || busy || !d.pauses}
                  onClick={() => toggle(j.key, j.name)}
                >
                  <span />
                  {saving === j.key
                    ? "Saving…"
                    : until === undefined
                      ? "Unknown"
                      : until
                        ? "Paused"
                        : "Enabled"}
                </button>
              </div>
            );
          })}
          <div className="cc-job">
            <div>
              <h3>Discord posting</h3>
              <Link className="cc-link" href="/#discord">
                Open bot controls →
              </Link>
              <p>Only unsent drafts are available in this preview.</p>
            </div>
            <b className="cc-off">Locked off</b>
          </div>
        </section>
      )}
      {tab === "Discord drafts" && (
        <section className="cc-inbox">
          <div className="gh-row">
            <h2>Discord review</h2>
            <b className="cc-off">Sending off</b>
          </div>
          <p>
            Copy or mark drafts reviewed. Review marks stay in this browser.
            Updated messages return to the queue.
          </p>
          <div className="cc-filter">
            <select
              value={filter}
              aria-label="Draft source"
              onChange={(e) => setFilter(e.target.value as Filter)}
            >
              {(
                [
                  "All",
                  "Weekly",
                  "Newsroom",
                  "Recruiting",
                  "Sportsbook",
                ] as const
              ).map((c) => (
                <option key={c} value={c}>
                  {c === "All" ? "All sources" : c}
                </option>
              ))}
            </select>
            {[false, true].map((value) => (
              <button
                key={String(value)}
                aria-pressed={showReviewed === value}
                onClick={() => setShowReviewed(value)}
              >
                {value ? "Reviewed" : "Pending"} (
                {
                  d.drafts.filter(
                    (a) =>
                      (filter === "All" || a.channel === filter) &&
                      reviewed.has(a.id) === value,
                  ).length
                }
                )
              </button>
            ))}
          </div>
          {temporary && (
            <p role="alert">
              Browser storage unavailable. Marks last for this visit only.
            </p>
          )}
          {!visible.length && (
            <p>
              No {showReviewed ? "reviewed" : "pending"} drafts for this
              selection.
            </p>
          )}
          {visible.map((item) => (
            <DraftCard
              item={item}
              key={item.id}
              mark={mark}
              reviewed={showReviewed}
            />
          ))}
        </section>
      )}
    </>
  );
}

function Checklist({
  name,
  rows,
  expand = false,
}: {
  name: string;
  rows: string[];
  expand?: boolean;
}) {
  if (!rows.length)
    return (
      <div className="cc-done">
        {name}
        <span className="gw-good">Clear ✓</span>
      </div>
    );
  return (
    <details className="cc-check" open={expand}>
      <summary>
        {name} <b>{rows.length}</b>
      </summary>
      <div>
        {rows.map((s, i) => (
          <span key={i}>{s}</span>
        ))}
      </div>
    </details>
  );
}
function DraftCard({
  item,
  mark,
  reviewed,
}: {
  item: Draft;
  mark: (id: string) => void;
  reviewed: boolean;
}) {
  const [message, setMessage] = useState("");
  return (
    <article className="cc-draft">
      <div className="gh-kicker">{item.channel}</div>
      <h3>{item.title}</h3>
      <p>{item.text}</p>
      <div className="cc-buttons">
        <button
          className="cc-btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(item.text);
              setMessage("Copied ✓");
            } catch {
              setMessage("Select the text to copy");
            }
          }}
        >
          Copy draft
        </button>
        <button className="cc-link" onClick={() => mark(item.id)}>
          {reviewed ? "Return to queue" : "Mark reviewed"}
        </button>
        <span role="status">{message}</span>
      </div>
    </article>
  );
}
