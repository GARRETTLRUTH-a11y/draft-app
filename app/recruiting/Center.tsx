"use client";
import { weekNumber } from "@/lib/dynasty";
import type { ClassTable } from "@/lib/classMovement";
import { ClassLeaders } from "@/components/ClassLeaders";
import { SchoolName } from "@/components/School";
import { RecruitStars } from "@/components/RecruitStars";
import { useMemberView } from "@/components/hub/MemberView";
import Link from "next/link";
import { useState } from "react";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import type { CenterResult, Prospect } from "@/lib/recruiting";

const tabs = ["Board", "Battles", "Classes", "Discord", "Updates"] as const;
type Tab = (typeof tabs)[number];
const number = (n: number) => n.toLocaleString("en-US");
const when = (s: string) =>
  new Date(s).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
const rank = (n: number) => (n > 0 ? "#" + n : "—");

export function Center() {
  const { result, login, error, busy, refresh } =
    useCommissionerFeed<CenterResult>("/api/genesis/recruiting");
  if (login)
    return (
      <section className="gw-setup">
        <div className="gh-kicker">Genesis Dynasty</div>
        <h2>League sign-in</h2>
        <p>
          Sign in with your Genesis account to compare prospects and classes.
        </p>
        <Link
          className="gh-btn"
          href={{
            pathname: "/login",
            query: {
              redirect:
                "/recruiting" +
                window.location.search +
                (window.location.hash === "#updates" ? "#updates" : ""),
            },
          }}
        >
          Sign in to recruiting →
        </Link>
      </section>
    );
  return (
    <>
      <div className="gw-toolbar rc-top">
        <div aria-live="polite">
          <b>
            {busy
              ? "Checking Dynasty…"
              : result
                ? result.week + " · Genesis Dynasty"
                : "Recruiting paused"}
          </b>
          <p>
            {result?.syncedAt
              ? "Dynasty sync · " + when(result.syncedAt)
              : "Checking the latest recruiting snapshot"}
          </p>
        </div>
        <button onClick={refresh} className="gh-btn" disabled={busy}>
          Refresh
        </button>
      </div>
      {error && <section role="alert">{error}</section>}
      {result && (
        <Dashboard key={result.season + "/" + result.week} data={result} />
      )}
    </>
  );
}
function ArchivedLeaders({ week, season }: { week: number; season: number }) {
  const { result, busy, error, refresh } = useCommissionerFeed<{
    season: number;
    table: ClassTable | null;
  }>(`/api/genesis/recruiting?week=${week}&classes=1`);
  if (result?.season === season && result.table?.week === week)
    return <ClassLeaders table={result.table} />;
  if (error)
    return (
      <p role="status">
        Couldn’t load class ranks.{" "}
        <button type="button" onClick={() => void refresh()}>
          Retry
        </button>
      </p>
    );
  return (
    <p role="status">
      {busy || !result
        ? "Loading class rankings…"
        : "No recruiting class snapshot for Week " + week + "."}
    </p>
  );
}
function Dashboard({ data: d }: { data: CenterResult }) {
  const member = useMemberView();
  const [tab, setTab] = useState<Tab>(
    member && window.location.hash === "#updates" ? "Updates" : "Board",
  );
  const [period, setPeriod] = useState(() => {
    const w = new URLSearchParams(location.search).get("week");
    return w && /^(?:[0-9]|1[0-5])$/.test(w) ? "Week " + w : d.week;
  });
  const currentWeek = weekNumber(d.week, d.season);
  const selectedWeek = period ? weekNumber(period, d.season) : currentWeek;
  const selected = d.tables?.find((t) => t.week === selectedWeek);
  const archive =
    member &&
    selectedWeek !== null &&
    currentWeek !== null &&
    selectedWeek < currentWeek &&
    (!selected ||
      (selectedWeek < currentWeek - 1 &&
        selected.rows.every((r) => r.change === null)));
  const changes = d.news.filter((n) => !period || n.period === period);
  const [school, setSchool] = useState(() => {
    const requested = new URLSearchParams(window.location.search).get("school");
    return requested && d.schools.includes(requested) ? requested : "";
  });
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState("");
  const [stars, setStars] = useState("");
  const [status, setStatus] = useState("");
  const [group, setGroup] = useState("");
  const [page, setPage] = useState(0);
  const [national, setNational] = useState(false);
  const [conf, setConf] = useState("");
  function reset() {
    setPage(0);
    setSchool("");
    setQuery("");
    setPosition("");
    setStars("");
    setStatus("");
    setGroup("");
  }
  function change(t: Tab) {
    setTab(t);
    setPage(0);
    if (t === "Battles") setStatus("");
  }
  const target = (p: Prospect) =>
    p.school === school || (!p.committed && p.top.includes(school));
  const term = query.trim().toLowerCase();
  const work = tab === "Board" || tab === "Battles";
  const rows = work
    ? d.rows.filter(
        (p) =>
          (tab !== "Battles" || p.battle) &&
          (!school || target(p)) &&
          (!term ||
            [
              p.name,
              p.place,
              p.archetype,
              p.pos,
              p.origin,
              p.school,
              ...p.top,
            ].some((t) => t?.toLowerCase().includes(term))) &&
          (!position || p.pos === position) &&
          (!stars || p.stars === Number(stars)) &&
          (!group || (group === "Transfers" ? p.transfer : !p.transfer)) &&
          (!status ||
            (status === "Uncommitted"
              ? !p.committed
              : status === "Signed"
                ? p.signed
                : status === "Genesis commits"
                  ? p.committed && !!p.school && d.schools.includes(p.school)
                  : p.committed)),
      )
    : [];
  const pageSize = 25;
  const last = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const index = Math.min(last, page);
  const classes = d.ranks.filter(
    (r) => (national || r.genesis) && (!conf || r.conference === conf),
  );
  function select(
    title: string,
    value: string,
    set: (s: string) => void,
    items: string[],
  ) {
    return (
      <select
        aria-label={title}
        value={value}
        onChange={(e) => {
          set(e.target.value);
          setPage(0);
        }}
      >
        <option value="">{title}</option>
        {items.map((item) => (
          <option key={item} value={item}>
            {title === "All stars" ? item + "★" : item}
          </option>
        ))}
      </select>
    );
  }
  function go(n: number) {
    setPage(n);
    document.getElementById("rc-tabs")?.scrollIntoView({ block: "start" });
  }
  const allSchools = [
    ...new Set([...d.schools, ...d.ranks.map((r) => r.name)]),
  ];
  const metrics = [
    [number(d.rows.length), "Prospects"],
    [number(d.battles), "Shared targets"],
    [number(d.commitCount), "Genesis commits"],
    member
      ? [number(d.news.filter((n) => n.period === d.week).length), "This week"]
      : [number(d.poll?.alerts.length ?? 0), "Alerts queued"],
  ];
  return (
    <>
      {!d.fresh && (
        <p className="gw-warning">
          Dynasty sync is delayed. Showing the latest available board.
        </p>
      )}
      <section className="rc-hero">
        <div className="gh-kicker">Recruiting board · {d.boardWeek}</div>
        <div className="rc-stats">
          {metrics.map(([n, label], i) => (
            <button
              key={label}
              onClick={() => {
                reset();
                if (i === 3) setPeriod(d.week);
                change(
                  i === 3
                    ? member
                      ? "Updates"
                      : "Discord"
                    : i === 1
                      ? "Battles"
                      : "Board",
                );
                if (i === 2) setStatus("Genesis commits");
              }}
            >
              <strong>{n}</strong>
              {label}
            </button>
          ))}
        </div>
      </section>
      <div
        id="rc-tabs"
        className="rc-tabs"
        role="group"
        aria-label="Recruiting sections"
      >
        {tabs
          .filter((t) => (member ? t !== "Discord" : t !== "Updates"))
          .map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => change(t)}>
              {t}
            </button>
          ))}
      </div>
      {work && (
        <section className="rc-list">
          <div className="rc-title">
            <h2>{tab === "Battles" ? "Genesis battles" : "National board"}</h2>
            <button className="rc-reset" onClick={reset}>
              Clear filters
            </button>
          </div>
          <p>
            {tab === "Battles"
              ? "Uncommitted prospects who list at least two Genesis schools."
              : "Select a prospect to see top schools, rankings and player details."}
          </p>
          <div className="rc-filters">
            <input
              aria-label="Search recruits"
              type="search"
              placeholder="Name, school, state or archetype"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
            {select("All schools", school, setSchool, allSchools)}
            {select(
              "All positions",
              position,
              setPosition,
              [...new Set(d.rows.map((p) => p.pos).filter(Boolean))].sort(),
            )}
            {select("All stars", stars, setStars, ["5", "4", "3", "2", "1"])}
            {select("All paths", group, setGroup, ["HS & JUCO", "Transfers"])}
            {tab === "Board" &&
              select("All statuses", status, setStatus, [
                "Uncommitted",
                "Committed",
                "Signed",
                "Genesis commits",
              ])}
          </div>
          <div className="rc-range">
            {number(rows.length)} matching ·{" "}
            {rows.length
              ? number(index * pageSize + 1) +
                "–" +
                number(Math.min(rows.length, (index + 1) * pageSize))
              : "0 shown"}
          </div>
          {rows.slice(index * pageSize, (index + 1) * pageSize).map((p) => (
            <Player key={p.id} p={p} />
          ))}
          {!rows.length && (
            <p className="rc-empty">
              {group === "Transfers" && !d.rows.some((p) => p.transfer)
                ? "No portal recruits have synced for this period."
                : "No matches. Try clearing a filter."}
            </p>
          )}
          {last > 0 && (
            <div className="rc-pages">
              <button disabled={!index} onClick={() => go(index - 1)}>
                ← Back
              </button>
              <span>
                {index + 1} / {last + 1}
              </span>
              <button disabled={index === last} onClick={() => go(index + 1)}>
                Next →
              </button>
            </div>
          )}
        </section>
      )}
      {tab === "Classes" && <ClassLeaders table={d.tables?.[0]} />}
      {tab === "Classes" && (
        <section className="rc-list">
          <div className="rc-title">
            <h2>Class rankings</h2>
            <span>{d.classWeek}</span>
          </div>
          <div className="rc-tools">
            <div className="gw-toggle">
              {["Genesis", "National"].map((s, i) => (
                <button
                  key={s}
                  aria-pressed={national === !!i}
                  onClick={() => {
                    setNational(!!i);
                    setConf("");
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
            {select(
              "All conferences",
              conf,
              setConf,
              [
                ...new Set(
                  d.ranks
                    .filter((r) => national || r.genesis)
                    .map((r) => r.conference)
                    .filter(Boolean),
                ),
              ].sort(),
            )}
          </div>
          <p>
            National rank · Recruiting and transfers combined. Select a school
            to see its class breakdown.
          </p>
          {!classes.length && (
            <p className="rc-empty">No class rankings in this snapshot.</p>
          )}
          {classes.map((c) => (
            <details key={c.name}>
              <summary>
                <span className="rc-rank">{rank(c.rank)}</span>
                <div>
                  <b>
                    <SchoolName name={c.name} auto={c.auto} />
                  </b>
                  <small>
                    {c.conference} · {rank(c.conferenceRank)}
                  </small>
                </div>
                <div className="rc-end">
                  <b>{c.commits} commits</b>
                  <small>{number(c.points)} pts</small>
                </div>
              </summary>
              <div className="rc-expanded">
                <p>
                  {c.five} × <RecruitStars stars={5} /> · {c.four} ×{" "}
                  <RecruitStars stars={4} /> · {number(c.nil)} NIL committed
                </p>
                <button
                  className="rc-reset"
                  onClick={() => {
                    reset();
                    setSchool(c.name);
                    change("Board");
                    go(0);
                  }}
                >
                  View targets and commits →
                </button>
              </div>
            </details>
          ))}
        </section>
      )}
      {tab === "Updates" && (
        <section className="rc-list">
          <div className="gh-row">
            <h2>Recruiting updates</h2>
            <select
              className="report-period"
              value={period}
              aria-label="Recruiting week"
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option value="">All weeks</option>
              {[
                ...new Set(
                  [
                    d.week,
                    ...(d.tables ?? []).map((t) => "Week " + t.week),
                    ...d.news.map((n) => n.period),
                    ...(member && currentWeek !== null && currentWeek <= 15
                      ? Array.from(
                          { length: currentWeek },
                          (_, i) => "Week " + (currentWeek - 1 - i),
                        )
                      : []),
                    period,
                  ].filter(Boolean),
                ),
              ].map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
          </div>
          {archive ? (
            <ArchivedLeaders
              key={selectedWeek}
              week={selectedWeek}
              season={d.season}
            />
          ) : (
            <ClassLeaders table={selected} />
          )}
          {!changes.length && (
            <p className="rc-empty">
              No Genesis signings, flips or commitment changes for this period
              yet.
            </p>
          )}
          {!changes.length && period && d.news.length > 0 && (
            <button className="rc-reset" onClick={() => setPeriod("")}>
              Show all {d.news.length} season updates →
            </button>
          )}
          {changes.map((n) => (
            <article className="report-event" key={n.id}>
              <small>
                {n.period} · {n.kind} · <RecruitStars stars={n.stars} />{" "}
                {n.position}
                {!!n.nationalRank &&
                  n.nationalRank > 0 &&
                  " · " +
                    (n.transfer ? "Portal" : "National") +
                    " #" +
                    n.nationalRank}
              </small>
              <h3>{n.headline}</h3>
              <div>
                {n.schools.map((t) => (
                  <Link key={t} href={"/teams?school=" + encodeURIComponent(t)}>
                    <SchoolName name={t} size={19} /> →
                  </Link>
                ))}
              </div>
            </article>
          ))}
        </section>
      )}
      {tab === "Discord" && <Discord data={d} />}
    </>
  );
}
function Player({ p }: { p: Prospect }) {
  return (
    <details>
      <summary>
        <span className="rc-rank">{rank(p.rank)}</span>
        <div>
          <b>{p.name}</b> <span className="rc-pos">{p.pos}</span>
          <small>
            {p.place || p.year} · <RecruitStars stars={p.stars} />
            {p.transfer ? " · Portal" : ""}
          </small>
        </div>
        <div className="rc-end">
          <b>
            {p.school ? (
              <SchoolName name={p.school} size={19} />
            ) : (
              p.stage || "Open"
            )}
          </b>
          <small>
            {p.committed
              ? p.signed
                ? "Signed"
                : "Committed"
              : p.targets.length
                ? p.targets.slice(0, 2).join(" · ") +
                  (p.targets.length > 2 ? " +" + (p.targets.length - 2) : "")
                : p.archetype}
          </small>
        </div>
      </summary>
      <div className="rc-expanded">
        <p>
          {[
            p.year,
            p.archetype,
            p.height > 0
              ? Math.floor(p.height / 12) + "′ " + (p.height % 12) + "″"
              : "",
            p.weight > 0 ? p.weight + " lb" : "",
            p.positionRank > 0 ? rank(p.positionRank) + " " + p.pos : "",
            p.trait ? "Development · " + p.trait : "",
            p.origin ? "From " + p.origin : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {p.top.length > 0 && (
          <>
            <h3>Top schools</h3>
            <div className="rc-chips">
              {p.top.map((name) => (
                <span
                  className={p.targets.includes(name) ? "rc-team" : ""}
                  key={name}
                >
                  {name}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </details>
  );
}
function Draft({ body }: { body: string }) {
  const [copied, setCopied] = useState("");
  return (
    <div className="rc-draft">
      <div>
        {body
          .split("\n")
          .map((line, i) =>
            line.startsWith("**") ? (
              <b key={i}>{line.replaceAll("**", "")}</b>
            ) : (
              <p key={i}>{line}</p>
            ),
          )}
      </div>
      <button
        className="rc-reset"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(body);
            setCopied("Copied ✓");
          } catch {
            setCopied("Select the draft text to copy");
          }
        }}
      >
        {copied || "Copy draft"}
      </button>
    </div>
  );
}
function Discord({ data: d }: { data: CenterResult }) {
  const [history, setHistory] = useState(false);
  const items = history ? d.news : d.poll?.alerts || [];
  const [example, setExample] = useState(false);
  const delayed =
    d.poll && Date.parse(d.checkedAt) - Date.parse(d.poll.checkedAt) > 3600000;
  return (
    <div className="rc-discord">
      <section>
        <div className="gh-kicker">Preview · Sending off</div>
        <h2>Discord updates</h2>
        {!!d.alertPause && (
          <p className="gw-warning">
            Scheduled tracking paused until{" "}
            {when(new Date(d.alertPause).toISOString())}.
          </p>
        )}
        <p>
          When enabled, checks every 30 minutes for commitments, flips,
          decommitments, transfers and signings involving Genesis schools.
          Updates appear after Dynasty syncs.
        </p>
        <p className={delayed ? "gw-warning" : "rc-sync"}>
          {d.poll
            ? "Last automatic check · " + when(d.poll.checkedAt)
            : "Waiting for the first automatic check"}
        </p>
        <h3>Weekly roundup</h3>
        <Draft key={d.digest} body={d.digest} />
        <button
          className="rc-reset"
          aria-expanded={example}
          onClick={() => setExample(!example)}
        >
          {example ? "Hide example" : "Preview a sample flip"}
        </button>
        {example && (
          <div className="rc-draft">
            <b>Example only · Flip</b>
            <p>Jordan Sample flips from LSU to Baylor</p>
            <p>
              <RecruitStars stars={5} /> QB · National #2
            </p>
          </div>
        )}
      </section>
      <section>
        <h2>Recruiting activity</h2>
        <div className="gw-toggle">
          <button aria-pressed={!history} onClick={() => setHistory(false)}>
            Queued ({d.poll?.alerts.length || 0})
          </button>
          <button aria-pressed={history} onClick={() => setHistory(true)}>
            Season feed ({d.news.length})
          </button>
        </div>
        <p>
          {history
            ? "Changes recorded by Dynasty this season. Existing commitments may predate tracking."
            : "The latest 60 drafts since tracking began. No messages have been sent."}
        </p>
        {!items.length && (
          <div className="rc-empty">
            {history
              ? "No changes recorded for Genesis schools yet."
              : "No new alerts. Existing commitments are on the board."}
          </div>
        )}
        {items.map((n) => (
          <Draft key={n.id} body={n.body} />
        ))}
      </section>
    </div>
  );
}
