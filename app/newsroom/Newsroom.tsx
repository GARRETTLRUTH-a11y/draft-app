"use client";
import { WeeklyIssue } from "./WeeklyIssue";
import type { PublishedWeek } from "@/lib/weeklyMirror";
import { ClassLeaders } from "@/components/ClassLeaders";
import {
  Score as Points,
  SchoolName,
  Scores,
  ScheduleKey,
} from "@/components/School";
import { RecruitingText } from "@/components/RecruitStars";
import { useMemberView } from "@/components/hub/MemberView";
import Link from "next/link";
import { useState } from "react";
import { Team } from "@/components/hub/Sections";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import type { NewsFeed } from "@/lib/newsroom";

type Row = NewsFeed["rankings"][number];
type Game = NewsFeed["games"][number];
const tabs = ["Weekly Preview","Power Rankings", "Results", "Recruiting", "Discord"] as const;
const stamp = (v: string | number) =>
  new Date(v).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
const record = (r: Pick<Row, "wins" | "losses">) => r.wins + "–" + r.losses;
const school = (s: string) => "/teams?school=" + encodeURIComponent(s);
const pct = (n: number | null) => (n === null ? "—" : n.toFixed(1) + "%");

export function Newsroom() {
  const { result, busy, login, error, refresh } = useCommissionerFeed<NewsFeed>(
    "/api/genesis/newsroom",
  );
  if (!result)
    return (
      <section className="gw-setup" aria-live="polite">
        <div className="gh-kicker">
          <i />
          Genesis Dynasty
        </div>
        <h1>
          Weekly <em>newsroom</em>
        </h1>
        {login ? (
          <>
            <p>
              Sign in with the Genesis account to see power rankings, game
              previews and recruiting headlines.
            </p>
            <Link
              className="gh-btn"
              href={{
                pathname: "/login",
                query: {
                  redirect:
                    "/newsroom" +
                    (["#recruiting", "#results"].includes(window.location.hash)
                      ? window.location.hash
                      : ""),
                },
              }}
            >
              League sign-in →
            </Link>
          </>
        ) : error ? (
          <>
            <p role="alert">{error}</p>
            <button className="gh-btn" onClick={refresh}>
              Try again
            </button>
          </>
        ) : (
          <p>Checking the schedule and standings…</p>
        )}
      </section>
    );
  return (
    <Edition
      key={result.season + "-" + result.week}
      d={result}
      busy={busy}
      refresh={refresh}
    />
  );
}

function Edition({
  d,
  busy,
  refresh,
}: {
  d: NewsFeed & {published?:PublishedWeek|null};
  busy: boolean;
  refresh: () => void;
}) {
  const member = useMemberView();
  const [tab, setTab] = useState<(typeof tabs)[number]>(() =>
    member && location.hash === "#recruiting"
      ? "Recruiting"
      : member && location.hash === "#results"
        ? "Results"
        : member && d.published && location.hash!=="#rankings" ? tabs[0] : tabs[1],
  );
  const h = d.highlight;
  const leader = d.rankings[0];
  const seed = (s: string) => {
    const r = d.rankings.find((t) => t.name === s)!;
    return (
      <Link href={school(s)}>
        #{r.rank} {s} ({record(r)})
      </Link>
    );
  };
  return (
    <>
      <div className="nr-bar">
        <div className="gh-kicker">
          <i /> Newsroom · {d.season} · Week {d.week}
        </div>
        <span className="nr-badge">
          {member ? "Weekly edition" : "Preview"}
        </span>
      </div>
      {tab!=="Weekly Preview" && <section className="nr-hero">
        <strong>
          {h ? "Game of the week" : "Power rankings"} ·{" "}
          {h
            ? h.score
              ? "Final"
              : h.picked
                ? "Commissioner pick"
                : "PvP"
            : "League leader"}
        </strong>
        {h ? (
          <>
            <h1>
              <SchoolName name={h.away} player size={36} />{" "}
              {h.score && <Points player value={h.score.away} />}{" "}
              <em>{h.score ? "–" : h.neutral ? "vs" : "at"}</em>{" "}
              <SchoolName name={h.home} player size={36} />{" "}
              {h.score && <Points player value={h.score.home} />}
            </h1>
            <div className="nr-seeds">
              {seed(h.away)}
              <span> / </span>
              {seed(h.home)}
            </div>
            <p>
              {h.score
                ? (h.score.away > h.score.home ? h.away : h.home) +
                  " wins by " +
                  Math.abs(h.score.away - h.score.home) +
                  "."
                : h.angle}
            </p>
            {!h.score && (
              <small>
                {h.kickoff
                  ? "Kickoff · " + stamp(h.kickoff)
                  : h.locked
                    ? "Awaiting final score"
                    : "Kickoff to be confirmed"}
              </small>
            )}
          </>
        ) : (
          <>
            <h1>
              <em>#1</em> {leader.name}
            </h1>
            <div>
              {record(leader)} · {leader.score.toFixed(1)} points
            </div>
            <p>No confirmed head-to-head matchup this week.</p>
          </>
        )}
      </section>}
      <div className="nr-bar nr-sync">
        <span>Dynasty sync · {d.syncedAt ? stamp(d.syncedAt) : "Unknown"}</span>
        <button disabled={busy} onClick={refresh}>
          {busy ? "Refreshing…" : "Refresh ↻"}
        </button>
      </div>
      {!d.fresh && (
        <p className="gw-warning">
          Showing the last available results. Waiting for a fresh Dynasty sync.
        </p>
      )}
      {d.rankings.some((t) => t.voidAdjusted) && (
        <details className="gw-warning">
          <summary>Voided PvP results excluded from Genesis rankings</summary>
          {d.rankings
            .filter((t) => t.voidAdjusted)
            .map((t) => (
              <p key={t.name}>
                {t.name} · Genesis {record(t)} · Dynasty {record(t.standing)}
              </p>
            ))}
        </details>
      )}
      {!!d.mismatches && (
        <details className="gw-warning">
          <summary>
            Provisional rankings · Compare{" "}
            {d.mismatches === 1 ? "1 record" : d.mismatches + " records"}
          </summary>
          <p>
            Rankings use verified final scores. The Dynasty standings show a
            different record for{" "}
            {d.mismatches === 1 ? "this team" : "these teams"}.
          </p>
          {d.rankings
            .filter((t) => t.mismatch)
            .map((t) => (
              <p key={t.name}>
                <Link href={school(t.name)}>{t.name}</Link> · Finals {record(t)}{" "}
                · Standings {t.standing ? record(t.standing) : "pending"}
              </p>
            ))}
        </details>
      )}
      <div className="nr-tabs" role="group" aria-label="Newsroom sections">
        {tabs
          .filter((t) => t==="Weekly Preview"? !!d.published : !member || t !== "Discord")
          .map((t) => (
            <button
              key={t}
              onClick={() => {
                setTab(t);
                if (member)
                  window.history.replaceState(
                    window.history.state,
                    "",
                    "/newsroom" +
                      (t === "Weekly Preview" ? "" : t==="Power Rankings"?"#rankings":"#" + t.toLowerCase()),
                  );
              }}
              aria-pressed={t === tab}
            >
              {t}
            </button>
          ))}
      </div>
      {tab==="Weekly Preview" && d.published ? <WeeklyIssue issue={d.published}/> : tab === "Power Rankings" || tab==="Weekly Preview" ? (
        <Board d={d} />
      ) : tab === "Results" ? (
        <Results d={d} />
      ) : tab === "Recruiting" ? (
        <Recruiting d={d} />
      ) : (
        <Drafts d={d} />
      )}
    </>
  );
}

function Board({ d }: { d: NewsFeed }) {
  const [conf, setConf] = useState("");
  const [sort, setSort] = useState("power");
  const rows = d.rankings.filter((t) => !conf || conf === t.conference);
  if (sort === "sos") rows.sort((a, b) => (b.sos ?? -1) - (a.sos ?? -1));
  return (
    <section>
      <div className="nr-bar">
        <h2>Genesis power rankings</h2>
        <div className="nr-filters">
          <select
            aria-label="Conference"
            value={conf}
            onChange={(e) => setConf(e.target.value)}
          >
            <option value="">All conferences</option>
            {Array.from(new Set(d.rankings.map((t) => t.conference)))
              .filter(Boolean)
              .sort()
              .map((c) => (
                <option key={c}>{c}</option>
              ))}
          </select>
          <select
            aria-label="Sort rankings"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="power">Power score</option>
            <option value="sos">Schedule strength</option>
          </select>
        </div>
      </div>
      <p>
        Select a school for its score breakdown and results.{" "}
        <Link href="/history#rankings">Past rankings →</Link>
      </p>
      <div className="nr-line nr-head" aria-hidden="true">
        <span>#</span>
        <span>School</span>
        <span>W–L</span>
        <span className="nr-pvp">PvP</span>
        <span>SOS</span>
        <span>Power</span>
        <span />
      </div>
      {rows.map((t) => (
        <details className="nr-rank" key={t.name}>
          <summary className="nr-line">
            <b>{t.rank}</b>
            <div className="nr-name">
              <Team name={t.name} auto={t.auto} />
              <small>
                {t.conference}
                {t.mismatch ? " · Check record" : ""}
              </small>
            </div>
            <span>
              <span className="sr-only">Record </span>
              {record(t)}
            </span>
            <span className="nr-pvp">
              <span className="sr-only">PvP </span>
              {t.pvpWins}–{t.pvpLosses}
            </span>
            <span>
              <span className="sr-only">Schedule strength </span>
              {pct(t.sos)}
            </span>
            <b>
              <span className="sr-only">Power </span>
              {t.score.toFixed(1)}
              {!!t.change && (
                <small className={t.change > 0 ? "gw-good" : "nr-down"}>
                  {t.change > 0 ? "↑" : "↓"}
                  {Math.abs(t.change)}
                </small>
              )}
            </b>
            <span aria-hidden="true" className="nr-chevron">
              +
            </span>
          </summary>
          <Breakdown t={t} />
        </details>
      ))}
      <details className="nr-formula">
        <summary>How rankings work</summary>
        <p>
          Record is worth 45 points, strength of schedule (SOS) 25, scoring
          margin 20 and roster rating 10. Genesis PvP games count twice for
          record and margin. Each margin is capped at 21 points in either
          direction. A tie on average earns 10 points for margin.
        </p>
        <p>
          SOS averages the win percentages of past opponents, excluding their
          games against this school. For early-season balance we add one win and
          one loss to each percentage, including the weighted team record. Teams
          without results start at 50% for both. Missing roster ratings default
          to 75.
        </p>
        <p>
          Scores round to one decimal after adding all components. Ties go to
          PvP wins, then total wins, then school name. Arrows compare against
          last week’s results recalculated with current ratings.
        </p>
      </details>
      {!!(d.skipped + d.excluded) && (
        <p>
          {d.skipped + d.excluded}{" "}
          {d.skipped + d.excluded === 1 ? "game was" : "games were"} excluded
          from the full schedule{" "}
          {d.issues.involvedGenesis + d.excluded === 0 ? "(CPU only)" : ""}{" "}
          because {d.skipped + d.excluded === 1 ? "it was" : "they were"} voided
          or could not be verified.{" "}
          {d.mismatches === 0
            ? "All Genesis records reconcile after exclusions."
            : ""}
        </p>
      )}
    </section>
  );
}

function Breakdown({ t }: { t: Row }) {
  return (
    <div className="nr-break">
      <div className="nr-parts">
        {(
          [
            ["Record", t.parts.record, 45],
            ["Schedule", t.parts.schedule, 25],
            ["Margin", t.parts.margin, 20],
            ["Roster", t.parts.roster, 10],
          ] as const
        ).map(([label, n, max]) => (
          <div key={label}>
            {label}
            <b>
              {n.toFixed(1)} / {max}
            </b>
            <meter min={0} max={max} value={n} aria-label={label} />
          </div>
        ))}
      </div>
      <p>
        PvP {t.pvpWins}–{t.pvpLosses} · Weighted margin{" "}
        {t.margin > 0 ? "+" : ""}
        {t.margin} · Overall {t.overall ?? "—"}
      </p>
      {t.schedule.map((g) => (
        <div className="nr-game" key={g.week + "-" + g.opponent}>
          <small>W{g.week}</small>
          <div>
            {g.home ? "vs" : "at"}{" "}
            <SchoolName
              name={g.opponent}
              auto={g.opponentAuto}
              player={g.opponentPlayer}
            />{" "}
            {g.pvp && "· PvP"}
            <small>
              Other games {g.oppWins}–{g.oppLosses}
            </small>
          </div>
          <b className={g.won ? "gw-good" : "nr-down"}>
            {g.won ? "W" : "L"}{" "}
            <Scores
              first={g.player}
              second={g.opponentPlayer}
              final={g.us + "–" + g.them}
            />
          </b>
        </div>
      ))}
      <Link href={school(t.name)}>Open {t.name} dashboard →</Link>
    </div>
  );
}

function Results({ d }: { d: NewsFeed }) {
  const [week, setWeek] = useState("");
  const [kind, setKind] = useState("");
  const games = d.games.filter(
    (g) =>
      (!week || g.week === Number(week)) &&
      (!kind || (kind === "pvp" ? g.pvp : g.upset)),
  );
  const weeks = Array.from(new Set(games.map((g) => g.week)));
  return (
    <section>
      <div className="nr-bar">
        <h2>Final scores</h2>
        <div className="nr-filters">
          <select
            aria-label="Week"
            value={week}
            onChange={(e) => setWeek(e.target.value)}
          >
            <option value="">All weeks</option>
            {Array.from({ length: d.week + 1 }, (_, i) => d.week - i).map(
              (w) => (
                <option value={w} key={w}>
                  Week {w}
                </option>
              ),
            )}
          </select>
          <select
            aria-label="Game type"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="">All games</option>
            <option value="pvp">PvP only</option>
            <option value="upsets">Upsets ({d.upsets.length})</option>
          </select>
        </div>
      </div>
      <p>
        Numbers show national rankings at kickoff. An upset means a lower-ranked
        or unranked team beat a Top 25 opponent.
      </p>
      <ScheduleKey />
      {!games.length && <p>No confirmed finals for this selection.</p>}
      {weeks.map((w) => {
        const finals = games.filter((g) => g.week === w);
        const recap = d.stories.find((s) => s.title === "Week " + w + " recap");
        return (
          <div key={w}>
            <h3>
              Week {w} · {finals.length}{" "}
              {finals.length === 1 ? "final" : "finals"}
            </h3>
            {!kind && recap && (
              <p className="nr-summary">
                {recap.text
                  .split("\n")
                  .slice(2)
                  .filter((s) => !s.startsWith("•"))
                  .join("\n")}
              </p>
            )}
            <div className="nr-grid">
              {finals.map((g) => (
                <Score key={g.away.key + "-" + g.home.key} g={g} />
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
function Score({ g }: { g: Game }) {
  return (
    <article>
      <strong>
        {g.pvp ? "PvP" : "CPU"} · Final{g.upset ? " · Upset" : ""}
      </strong>
      {[g.away, g.home].map((s) => (
        <div
          className={
            "nr-bar " +
            (s.score === Math.max(g.away.score, g.home.score) ? "nr-win" : "")
          }
          key={s.key}
        >
          <SchoolName
            name={s.name}
            auto={s.auto}
            rank={s.poll}
            player={s.player}
            size={27}
          />
          <b>
            <Points player={s.player} value={s.score} />
          </b>
        </div>
      ))}
    </article>
  );
}
function Recruiting({ d }: { d: NewsFeed }) {
  const c = d.recruiting;
  return (
    <section>
      <div className="nr-bar">
        <h2>Recruiting headlines</h2>
        <Link href="/recruiting">Full recruiting board →</Link>
      </div>
      {c ? (
        <>
          <ClassLeaders table={c.classes} />
          {(
            [
              ["Latest changes · " + c.period, c.recent],
              ["Commitments", c.commits],
              ["Shared targets", c.battles],
            ] as const
          ).map(([title, list]) => (
            <div key={title}>
              <h3>{title}</h3>
              {list.length ? (
                <div className="nr-grid">
                  {list.map((item, i) => (
                    <article key={i}>
                      <strong>{item.label}</strong>
                      <h4>{item.headline}</h4>
                      <p>
                        <RecruitingText text={item.detail} />
                      </p>
                    </article>
                  ))}
                </div>
              ) : (
                <p>No updates in this snapshot.</p>
              )}
            </div>
          ))}
        </>
      ) : (
        <p>
          Recruiting data is unavailable for this sync. Try refreshing after the
          next update.
        </p>
      )}
    </section>
  );
}
function Drafts({ d }: { d: NewsFeed }) {
  const [notice, setNotice] = useState("");
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Copied to clipboard.");
    } catch {
      setNotice("Select the text and copy it manually.");
    }
  }
  return (
    <section>
      <div className="nr-bar">
        <h2>Discord drafts · {d.stories.length}</h2>
        <Link href="/commissioner">Control center →</Link>
      </div>
      <p>
        Preview only. Nothing posts to Discord. Review drafts and manage the
        schedule in the control center.
      </p>
      <p>
        {d.pause === null
          ? "Schedule status unavailable"
          : d.pause
            ? "Background drafts paused until " + stamp(d.pause)
            : "Background drafts enabled"}{" "}
        ·{" "}
        {d.lastCheck
          ? "Last saved " + stamp(d.lastCheck)
          : "No scheduled edition saved yet"}
      </p>
      {!d.stories.length && (
        <p>Waiting for verified results or a fresh sync.</p>
      )}
      {d.stories.map((s, i) => (
        <article key={i} className="nr-story">
          <div className="nr-bar">
            <h4>{s.title}</h4>
            <button onClick={() => copy(s.text)}>Copy draft</button>
          </div>
          <div className="gw-draft">{s.text}</div>
        </article>
      ))}
      {notice && (
        <button
          role="status"
          className="nr-notice"
          onClick={() => setNotice("")}
        >
          {notice} ×
        </button>
      )}
    </section>
  );
}
