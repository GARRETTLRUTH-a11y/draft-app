"use client";
import { RecruitStars } from "@/components/RecruitStars";
import { useMemberView } from "@/components/hub/MemberView";
import Link from "next/link";
import { useState } from "react";
import type { CenterResult } from "@/lib/recruiting";

const tabs = ["Targets", "Saved", "Commits", "National"] as const;
type Tab = (typeof tabs)[number];
function readList(key: string) {
  try {
    const ids = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(ids))
      return new Set<string>(ids.filter((v) => typeof v === "string"));
  } catch {}
  return new Set<string>();
}
export function Watchlist({
  team,
  board,
}: {
  team: string;
  board: CenterResult;
}) {
  const member = useMemberView();
  const key =
    (member ? "genesis:league:watch:" : "genesis:preview:watch:") +
    board.season +
    ":" +
    team;
  const [saved, setSaved] = useState(() => readList(key));
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>(
    member && board.rows.some((p) => p.committed && p.school === team)
      ? "Commits"
      : "Targets",
  );
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState("");
  const [battles, setBattles] = useState(false);
  const [limit, setLimit] = useState(8);
  function toggle(id: string) {
    const ids = new Set(saved);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    setSaved(ids);
    try {
      localStorage.setItem(key, JSON.stringify([...ids]));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  const rank = board.ranks.find((t) => t.name === team);
  const targets = board.rows.filter(
    (p) => !p.committed && p.targets.includes(team),
  );
  const commits = board.rows.filter((p) => p.committed && p.school === team);
  const list = board.rows.filter((p) => saved.has(p.id));
  const group =
    tab === "Saved"
      ? list
      : tab === "Commits"
        ? commits
        : tab === "National"
          ? board.rows
          : targets;
  const term = query.trim().toLowerCase();
  const filtered = group.filter(
    (p) =>
      (!pos || p.pos === pos) &&
      (!battles || p.battle) &&
      (!term ||
        [p.name, p.place, p.archetype, p.school, ...p.top].some((t) =>
          t?.toLowerCase().includes(term),
        )),
  );
  function clear() {
    setPos("");
    setQuery("");
    setBattles(false);
    setLimit(8);
  }
  return (
    <section className="td-watch" id="recruits">
      <div className="gh-row">
        <h2>Recruiting</h2>
        <Link
          className="td-text"
          href={"/recruiting?school=" + encodeURIComponent(team)}
        >
          Full board →
        </Link>
      </div>
      <p>
        {board.boardWeek} · {team}
      </p>
      <div className="td-totals">
        <span>
          <b>{rank?.rank ? "#" + rank.rank : "—"}</b>Class rank
        </span>
        <span>
          <b>{commits.length}</b>Commits
        </span>
        <span>
          <b>{targets.filter((p) => p.battle).length}</b>Shared targets
        </span>
      </div>
      {board.classWeek !== board.boardWeek && (
        <p>Class rankings from {board.classWeek}</p>
      )}
      {member &&
        board.news
          .filter((n) => n.period === board.week && n.schools.includes(team))
          .slice(0, 3)
          .map((n) => (
            <p key={n.id} className="team-event">
              <strong>
                <RecruitStars stars={n.stars} /> · {n.period}
              </strong>{" "}
              {n.headline}
            </p>
          ))}
      <div className="td-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              setTab(t);
              clear();
            }}
          >
            {t}
            {t === "Saved" ? " (" + list.length + ")" : ""}
          </button>
        ))}
      </div>
      <p className="td-help">
        {tab === "Targets"
          ? "Uncommitted recruits listing " +
            team +
            " among their top schools. "
          : tab === "National"
            ? "Find any prospect in this season’s class. "
            : tab === "Commits"
              ? "Committed and signed prospects. "
              : ""}
        {failed
          ? "Storage unavailable. Changes last until you leave this view."
          : "Stars save to this browser for " + team + " only."}
      </p>
      {tab === "Saved" && saved.size > list.length && (
        <p>
          {saved.size - list.length} saved prospects absent from this snapshot.
        </p>
      )}
      <div className="td-filter">
        <input
          aria-label="Search prospects"
          type="search"
          placeholder="Find a prospect"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(8);
          }}
        />
        <select
          aria-label="Position"
          value={pos}
          onChange={(e) => {
            setPos(e.target.value);
            setLimit(8);
          }}
        >
          <option value="">All positions</option>
          {[...new Set(group.map((p) => p.pos))].sort().map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </div>
      <div className="gh-row td-count">
        <small aria-live="polite">
          {filtered.length.toLocaleString("en-US")} matching
        </small>
        {tab === "Targets" && (
          <button
            className="td-pill"
            aria-pressed={battles}
            onClick={() => {
              setBattles(!battles);
              setLimit(8);
            }}
          >
            Shared only
          </button>
        )}
      </div>
      {!filtered.length &&
        (tab === "Saved" && !list.length ? (
          <p>
            Tap the star beside a recruit to start your watchlist.{" "}
            <button
              className="td-text"
              onClick={() => {
                setTab("Targets");
                clear();
              }}
            >
              Browse targets →
            </button>
          </p>
        ) : (
          <p>
            No prospects found.{" "}
            {(term || pos || battles) && (
              <button className="td-text" onClick={clear}>
                Clear filters
              </button>
            )}
          </p>
        ))}
      {filtered.slice(0, limit).map((p) => {
        const watching = saved.has(p.id);
        const other = p.targets.filter((t) => t !== team);
        return (
          <div className="td-player" key={p.id}>
            <button
              className="td-star"
              aria-label={(watching ? "Remove " : "Save ") + p.name}
              aria-pressed={watching}
              onClick={() => toggle(p.id)}
            >
              {watching ? "★" : "☆"}
            </button>
            <details>
              <summary>
                <strong>{p.name}</strong> · {p.pos}
                <span>
                  <RecruitStars stars={p.stars} />{" "}
                  {p.rank > 0 && " · #" + p.rank}
                </span>
                <small>
                  {p.committed
                    ? (p.signed ? "Signed" : "Committed") +
                      (p.school ? " · " + p.school : "")
                    : other.length
                      ? "Also in the mix · " + other.join(", ")
                      : [p.archetype, p.place].filter(Boolean).join(" · ") ||
                        p.stage}
                </small>
              </summary>
              <p>
                {[
                  p.transfer ? "Transfer" : "High school",
                  p.archetype,
                  p.place,
                  p.stage,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {p.top.length > 0 && <p>Top schools · {p.top.join(", ")}</p>}
            </details>
          </div>
        );
      })}
      {filtered.length > limit && (
        <button
          className="td-text td-more"
          onClick={() => setLimit(limit + 12)}
        >
          Show more prospects ↓
        </button>
      )}
    </section>
  );
}
