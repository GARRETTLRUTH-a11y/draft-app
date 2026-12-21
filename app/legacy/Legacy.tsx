"use client";
import { Matchup, Scores } from "@/components/School";
import { useMemberView } from "@/components/hub/MemberView";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { Team } from "@/components/hub/Sections";
import { supabase } from "@/lib/supabaseClient";
import {
  careers,
  weights,
  type LegacyFeed,
  type Career,
  type Change,
  type Trophy,
  type Plaque,
} from "@/lib/legacy";
import { rivalries, type Result } from "@/lib/records";

const endpoint = "/api/genesis/legacy";
const sections = {
  rank: "Rankings",
  coach: "Profiles",
  hall: "Hall of Fame",
  titles: "Title credits",
};
type Tab = keyof typeof sections;
type Editor =
  { kind: "plaque"; entry: Plaque } | { kind: "title"; title: Trophy };
const record = (w: number, l: number) => (w + l ? w + "–" + l : "—");
const trophyLabel = (t: Trophy) =>
  t.national
    ? "National champion"
    : (t.conference || "Conference") + " champion";
const school = (r: Career) => r.current || r.seasons[0]?.teams[0];
const initials = (s: string) =>
  s
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
const address = () => {
  const hash = window.location.hash.slice(1);
  const p = new URLSearchParams(hash);
  const selected = p.get("coach");
  return {
    tab: (selected
      ? "coach"
      : hash === "titles" || hash === "hall"
        ? hash
        : "rank") as Tab,
    selected,
  };
};
export function Legacy() {
  const { result, busy, login, error, refresh } =
    useCommissionerFeed<LegacyFeed>(endpoint);
  if (!result)
    return (
      <section className="gw-setup" aria-live="polite">
        <div className="gh-kicker">
          <i />
          Genesis Dynasty
        </div>
        <h1>
          Coach <em>legacy</em>
        </h1>
        {login ? (
          <>
            <p>
              Sign in with the Genesis account to see coaching careers,
              rivalries and championships.
            </p>
            <Link
              className="gh-btn"
              href={{
                pathname: "/login",
                query: { redirect: "/legacy" + window.location.hash },
              }}
            >
              League sign-in →
            </Link>
          </>
        ) : error ? (
          <>
            <p role="alert">{error}</p>
            <button className="gh-btn" onClick={refresh}>
              Retry
            </button>
          </>
        ) : (
          <p>Matching coaches to season results and championships…</p>
        )}
      </section>
    );
  return (
    <Center key={result.season} feed={result} busy={busy} refresh={refresh} />
  );
}
function Center({
  feed,
  busy,
  refresh,
}: {
  feed: LegacyFeed;
  busy: boolean;
  refresh: () => void;
}) {
  const [updated, setUpdated] = useState<LegacyFeed | null>(null);
  const d =
    updated && feed.revision !== null && updated.revision! > feed.revision
      ? updated
      : feed;
  const member = useMemberView();
  const ranked = careers(d);
  const [location, navigate] = useState(address);
  const { tab, selected } = location;
  const coach = ranked.find((c) => c.name === selected) ?? ranked[0];
  const [editing, edit] = useState<{ editor: Editor; revision: number } | null>(
    null,
  );
  const [notice, setNotice] = useState("");
  const [q, search] = useState("");
  const [active, filter] = useState(false);
  useEffect(() => {
    const follow = () => navigate(address());
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  function go(target: Tab, n = coach?.name) {
    setNotice("");
    const hash =
      target === "coach" ? "coach=" + encodeURIComponent(n || "") : target;
    window.history.pushState(null, "", window.location.pathname + "#" + hash);
    navigate({ tab: target, selected: n });
    document.getElementById("legacy-tabs")?.scrollIntoView({ block: "start" });
  }
  function open(editor: Editor) {
    if (d.revision !== null) {
      setNotice("");
      edit({ editor, revision: d.revision });
    }
  }
  function manage(name?: string) {
    const entry =
      d.hall.find((h) => h.name === name) ??
      ({
        name: name || "",
        classYear: d.season,
        status: "nominee",
        note: "",
      } as Plaque);
    open({ kind: "plaque", entry });
  }
  const pending = d.trophies.filter((t) => !t.coach).length;
  const classes = d.hall.filter((p) => p.status === "inducted");
  const choose = (name: string) => go("coach", name);
  const locked = d.revision === null;
  const sortNames = ranked
    .map((c) => c.name)
    .sort((a, b) => a.localeCompare(b));
  return (
    <>
      <section className="lg-hero">
        <div className="gh-kicker">
          <i />
          Genesis Dynasty
        </div>
        <h1>
          Coach <em>legacy</em>
        </h1>
        <div className="hb-numbers">
          <div>
            <b>{ranked.length}</b>Coaches
          </div>
          <div>
            <b>{d.trophies.length}</b>User titles
          </div>
          <div>
            <b>
              {member
                ? ranked.filter((c) => c.honors.length).length
                : classes.length}
            </b>
            {member ? "Title winners" : "Hall of Famers"}
          </div>
        </div>
      </section>
      <div className="hb-row hb-sync">
        <span>
          {d.season} · {ranked.filter((t) => t.current).length} active · Partial
          history
        </span>
        <button disabled={busy} onClick={refresh}>
          {busy ? "Refreshing…" : "Refresh ↻"}
        </button>
      </div>
      {locked && !member && (
        <p role="alert">
          Private storage unavailable. Hall edits are disabled and manual
          credits may be missing.
        </p>
      )}
      {(!d.honorsAvailable || d.missing.length > 0 || !d.fresh) && (
        <p className="gw-warning">
          Some results are missing or delayed. Rankings are provisional.
        </p>
      )}
      <div
        id="legacy-tabs"
        role="group"
        aria-label="Legacy sections"
        className="hb-tabs"
      >
        {(Object.keys(sections) as Tab[]).map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => go(t)}>
            {member && t === "hall" ? "Title leaders" : sections[t]}
            {t === "titles" && pending > 0 && " (" + pending + ")"}
          </button>
        ))}
      </div>
      {notice && (
        <p className="gw-good" role="status">
          {notice}
        </p>
      )}
      {tab === "rank" ? (
        <>
          {!member && pending > 0 && (
            <button className="lg-review hb-row" onClick={() => go("titles")}>
              <span>
                {pending} {pending === 1 ? "title needs" : "titles need"} a
                coach match
              </span>
              <span>Review →</span>
            </button>
          )}
          <section>
            <div className="hb-row">
              <h2>Career rankings</h2>
              <div className="hb-controls">
                <input
                  type="search"
                  aria-label="Find coach or school"
                  placeholder="Coach or school"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
                <label>
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => filter(e.target.checked)}
                  />
                  Active only
                </label>
              </div>
            </div>
            <details className="hb-source">
              <summary>How legacy points work</summary>
              <p>
                Each PvP win earns {weights.pvp} points and each CPU win earns{" "}
                {weights.cpu}. A national title adds {weights.national} and a
                conference title adds {weights.conference}. Ties go to PvP wins,
                then win percentage, then name.
              </p>
              <p>
                Older scores are incomplete. Different coach aliases stay
                separate. Unassigned championships earn no points until
                reviewed. <Link href="/history">Check the record books →</Link>
              </p>
            </details>
            <div className="lg-table lg-head">
              <span>#</span>
              <span>Coach</span>
              <span>W–L</span>
              <span className="lg-wide">PvP</span>
              <span>Titles</span>
              <span>Pts</span>
              <span />
            </div>
            {ranked
              .filter(
                (r) =>
                  (!active || r.current) &&
                  [r.name, r.current, ...r.seasons.flatMap((s) => s.teams)]
                    .join(" ")
                    .toLowerCase()
                    .includes(q.toLowerCase().trim()),
              )
              .map((r) => (
                <button
                  key={r.name}
                  className="lg-table lg-row"
                  onClick={() => choose(r.name)}
                >
                  <strong>{r.rank}</strong>
                  <span className="lg-identity">
                    <i>{initials(r.name)}</i>
                    <span>
                      <b>
                        {r.name}
                        {r.plaque?.status === "inducted" && " ★"}
                      </b>
                      <small>{r.current || "Past coach"}</small>
                    </span>
                  </span>
                  <span>{record(r.wins, r.losses)}</span>
                  <span className="lg-wide">
                    {record(r.pvpWins, r.pvpLosses)}
                  </span>
                  <span>{r.honors.length}</span>
                  <strong>{r.points}</strong>
                  <span>›</span>
                </button>
              ))}
            <p className="lg-nothing">No matching coaches.</p>
          </section>
        </>
      ) : tab === "coach" ? (
        coach ? (
          <>
            <div className="hb-row">
              <select
                aria-label="Coach profile"
                value={coach.name}
                onChange={(e) => choose(e.target.value)}
              >
                {sortNames.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              {!member && (
                <button disabled={locked} onClick={() => manage(coach.name)}>
                  {coach.plaque ? "Manage entry" : "Nominate coach"} →
                </button>
              )}
            </div>
            <Profile key={coach.name} r={coach} choose={choose} />
          </>
        ) : (
          <p>No coaches found.</p>
        )
      ) : member && tab === "hall" ? (
        <section>
          <h2>Title leaders</h2>
          <p>
            National championships first, then conference titles. Only titles
            matched to a coach count.
          </p>
          <div className="lg-grid">
            {ranked
              .filter((c) => c.honors.length)
              .sort(
                (a, b) =>
                  b.national - a.national || b.conference - a.conference,
              )
              .map((c) => (
                <article key={c.name} className="lg-medal">
                  <small>{c.honors.length} titles</small>
                  <h4>{c.name}</h4>
                  <b>
                    {c.national} national · {c.conference} conference
                  </b>
                  <p>
                    {c.honors.map((t) => t.winner + " " + t.year).join(" · ")}
                  </p>
                  <button onClick={() => choose(c.name)}>
                    Coach profile →
                  </button>
                </article>
              ))}
          </div>
          {!ranked.some((c) => c.honors.length) && (
            <p>No credited titles yet.</p>
          )}
        </section>
      ) : tab === "hall" ? (
        <section>
          <div className="hb-row">
            <h2>Hall of Fame</h2>
            <button
              className="lg-primary"
              disabled={locked || !ranked.length}
              onClick={() => manage()}
            >
              + Add coach
            </button>
          </div>
          <p>
            Choose a class year and write a tribute. Nominations stay separate
            until you induct a coach. All decisions stay in this preview.
          </p>
          {locked ? (
            <p>Hall entries unavailable.</p>
          ) : (
            <>
              {!classes.length && (
                <div className="lg-empty">
                  <i className="gh-trophy" aria-hidden="true" />
                  <h3>The inaugural class</h3>
                  <p>No coaches inducted yet.</p>
                </div>
              )}
              {Array.from(new Set(classes.map((p) => p.classYear)))
                .sort((a, b) => b - a)
                .map((y) => (
                  <div key={y}>
                    <h3>Class of {y}</h3>
                    <div className="lg-grid">
                      {classes
                        .filter((p) => p.classYear === y)
                        .map((p) => (
                          <PlaqueCard
                            key={p.name}
                            p={p}
                            manage={manage}
                            choose={choose}
                            r={ranked.find((c) => c.name === p.name)}
                          />
                        ))}
                    </div>
                  </div>
                ))}
              <h3>Nominees</h3>
              {!d.hall.some((p) => p.status === "nominee") && (
                <p>No pending nominations.</p>
              )}
              <div className="lg-grid">
                {d.hall
                  .filter((p) => p.status === "nominee")
                  .map((p) => (
                    <PlaqueCard
                      key={p.name}
                      p={p}
                      r={ranked.find((c) => c.name === p.name)}
                      manage={manage}
                      choose={choose}
                    />
                  ))}
              </div>
            </>
          )}
        </section>
      ) : (
        <section>
          <h2>Championship credits</h2>
          <p>
            Only user-won titles appear here. Conflicting matches remain
            unassigned. Review the recorded names or restore automatic matching
            at any time.
          </p>
          {([false, true] as const).map((assigned) => {
            const list = d.trophies.filter((t) => !!t.coach === assigned);
            return list.length ? (
              <div key={String(assigned)}>
                <h3>
                  {assigned ? "Credited" : "Needs review"} · {list.length}
                </h3>
                <div className="lg-grid">
                  {list.map((t) => (
                    <article key={t.id} className="lg-medal">
                      <small>
                        {t.year} · {trophyLabel(t)}
                      </small>
                      <h4>{t.winner}</h4>
                      <p>
                        {t.score} vs {t.loser}
                      </p>
                      <b>{t.coach || "Unassigned"}</b>
                      <p>{t.basis}</p>
                      {!assigned &&
                        t.evidence.map((e) => (
                          <div className="lg-source" key={e.name}>
                            {e.name} · {e.reason}
                          </div>
                        ))}
                      {!member && (
                        <button
                          disabled={locked}
                          onClick={() => open({ kind: "title", title: t })}
                        >
                          {assigned ? "Review credit" : "Assign coach"} →
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              </div>
            ) : null;
          })}
          {!d.trophies.length && <p>No user title games available.</p>}
        </section>
      )}
      {editing && (
        <EditDialog
          key={editing.revision}
          editor={editing.editor}
          revision={editing.revision}
          data={d}
          names={sortNames}
          close={() => edit(null)}
          saved={(data, message) => {
            setUpdated(data);
            edit(null);
            setNotice(message);
            document.getElementById("legacy-tabs")?.scrollIntoView();
          }}
        />
      )}
    </>
  );
}
function PlaqueCard({
  p,
  r,
  choose,
  manage,
}: {
  p: Plaque;
  r?: Career;
  choose: (n: string) => void;
  manage: (n: string) => void;
}) {
  return (
    <article
      className={"lg-medal " + (p.status === "inducted" ? "lg-plaque" : "")}
    >
      <small>
        {p.status === "inducted" ? "Inducted" : "Nominated"} · {p.classYear}
      </small>
      <h4>{p.name}</h4>
      {r && (
        <p>
          {record(r.wins, r.losses)} · {r.honors.length} titles · {r.points} pts
        </p>
      )}
      {p.note && <blockquote>{p.note}</blockquote>}
      <div className="hb-row">
        {r && <button onClick={() => choose(p.name)}>Profile →</button>}
        <button onClick={() => manage(p.name)}>Manage</button>
      </div>
    </article>
  );
}
function Profile({ r, choose }: { r: Career; choose: (n: string) => void }) {
  const pairs = rivalries(r.games, "Coaches");
  return (
    <>
      <section className="lg-bio">
        <div className="hb-row">
          <div>
            <small>
              #{r.rank} all-time · {r.points} legacy points
            </small>
            <h2>{r.name}</h2>
          </div>
          {school(r) && (
            <div>
              {!r.current && <small>Last recorded school</small>}
              <Team name={school(r)!} />
            </div>
          )}
        </div>
        {r.plaque && (
          <p>
            ★ {r.plaque.status === "inducted" ? "Hall of Fame" : "Nominee"} ·
            Class of {r.plaque.classYear}
          </p>
        )}
        <div className="lg-stats">
          {[
            [record(r.wins, r.losses), "Career"],
            [record(r.pvpWins, r.pvpLosses), "PvP"],
            [r.games.length ? (r.pct * 100).toFixed(1) + "%" : "—", "Win rate"],
            [r.best, "Best win streak"],
            [r.pf + "–" + r.pa, "Points for / against"],
            [
              r.run ? (r.run > 0 ? "W" : "L") + Math.abs(r.run) : "—",
              "Current run",
            ],
          ].map(([v, k]) => (
            <div key={k}>
              <b>{v}</b>
              {k}
            </div>
          ))}
        </div>
        <p>
          {r.pvpWins} PvP wins × {weights.pvp} + {r.cpu} CPU wins ×{" "}
          {weights.cpu} + {r.national} national titles × {weights.national} +{" "}
          {r.conference} conference titles × {weights.conference}
        </p>
      </section>
      <section>
        <h2>Trophy cabinet</h2>
        <div className="lg-grid">
          {r.honors.map((t) => (
            <article className="lg-medal lg-award" key={t.id}>
              <i className="gh-trophy" aria-hidden="true" />
              <div>
                <small>
                  {t.year} · {t.winner}
                </small>
                <h4>{trophyLabel(t)}</h4>
                <p>
                  {t.score} vs {t.loser} · {t.basis}
                </p>
              </div>
            </article>
          ))}
        </div>
        {!r.honors.length && <p>No championship credits yet.</p>}
      </section>
      <div className="lg-columns">
        <section>
          <h2>Season history</h2>
          <p>Recorded games across all schools</p>
          {r.seasons.map((s) => (
            <details className="hb-detail" key={s.year}>
              <summary className="lg-summary">
                <strong>{s.year}</strong>
                <b>{s.teams.join(" · ")}</b>
                <span>{record(s.wins, s.losses)}</span>
                <i />
              </summary>
              <GameList games={s.games} name={r.name} />
            </details>
          ))}
          {!r.seasons.length && <p>No results yet.</p>}
        </section>
        <section>
          <h2>Rivalries</h2>
          <p>Head-to-head results against known coaches</p>
          {pairs.map((p) => {
            const left = p.left === r.name;
            const other = left ? p.right : p.left;
            return (
              <details className="hb-detail" key={other}>
                <summary className="lg-summary lg-rival">
                  <b>{other}</b>
                  <span>
                    {left ? record(p.wins, p.losses) : record(p.losses, p.wins)}
                  </span>
                  <i />
                </summary>
                <GameList games={p.games} name={r.name} />
                <button onClick={() => choose(other)}>View {other} →</button>
              </details>
            );
          })}
          {!pairs.length && <p>No named opponents yet.</p>}
        </section>
      </div>
    </>
  );
}
function GameList({ games, name }: { games: Result[]; name: string }) {
  return (
    <div className="lg-games">
      {games.length ? (
        [...games].reverse().map((g, i) => {
          const [us, other] = g.a.coach === name ? [g.a, g.b] : [g.b, g.a];
          const won = us.score > other.score;
          return (
            <div key={i}>
              <small>
                {g.year} · {g.stage} · {g.source}
              </small>
              <div className="hb-row">
                <span>
                  <Matchup
                    away={us.team}
                    home={other.team}
                    awayPlayer={us.human}
                    homePlayer={other.human}
                    separator="vs"
                  />{" "}
                  {other.coach
                    ? "· " + other.coach
                    : !other.human
                      ? "· CPU"
                      : ""}
                </span>
                <b className={won ? "gw-good" : "hb-loss"}>
                  {won ? "W" : "L"}{" "}
                  <Scores
                    final={us.score + "–" + other.score}
                    first={us.human}
                    second={other.human}
                  />
                </b>
              </div>
            </div>
          );
        })
      ) : (
        <p>Only the title credit is available for this season.</p>
      )}
    </div>
  );
}
function EditDialog({
  editor,
  revision,
  data,
  names,
  close,
  saved,
}: {
  editor: Editor;
  revision: number;
  data: LegacyFeed;
  names: string[];
  close: () => void;
  saved: (d: LegacyFeed, message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const entry = editor.kind === "plaque" ? editor.entry : null;
  const title = editor.kind === "title" ? editor.title : null;
  const [coach, select] = useState(entry?.name || title?.coach || "");
  const [year, setYear] = useState(entry?.classYear ?? data.season);
  const [status, decide] = useState<Plaque["status"]>(
    entry?.status ?? "nominee",
  );
  const [note, write] = useState(entry?.note || "");
  const [draft, review] = useState<Change | null>(null);
  const [error, warn] = useState("");
  const [saving, save] = useState(false);
  const existing = entry && data.hall.find((p) => p.name === entry.name);
  const meta = { season: data.season, revision };
  const changed = data.revision !== revision;
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  async function commit() {
    if (!draft || saving || changed) return;
    save(true);
    warn("");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw Error("Sign in as commissioner to continue.");
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: {
          authorization: "Bearer " + session.access_token,
          "content-type": "application/json",
        },
        body: JSON.stringify(draft),
      });
      const result = await response.json();
      if (!response.ok || result.revision !== revision + 1)
        throw Error(
          result.error || "Unable to confirm the change. Refresh to check.",
        );
      saved(
        result,
        draft.action === "save"
          ? draft.entry.name +
              (draft.entry.status === "inducted"
                ? " · Hall of Fame class of "
                : " · Nominated for ") +
              draft.entry.classYear
          : draft.action === "remove"
            ? "Hall entry removed."
            : "Title credit updated. Legacy points recalculated.",
      );
    } catch (e) {
      warn(
        e instanceof Error
          ? e.message
          : "Unable to verify this edit. Refresh to check.",
      );
      save(false);
    }
  }
  const target =
    draft?.action === "remove"
      ? "Remove " + draft.name + " from the Hall register?"
      : draft?.action === "reset"
        ? "Restore automatic title matching?"
        : draft?.action === "credit"
          ? draft.coach
            ? "Credit this title to " + draft.coach + "?"
            : "Hold this title without credit?"
          : draft?.action === "save"
            ? (draft.entry.status === "inducted"
                ? "Hall of Fame"
                : "Nomination") +
              " · " +
              draft.entry.name +
              " · Class of " +
              draft.entry.classYear
            : "";
  return (
    <dialog
      className="lg-dialog"
      ref={dialog}
      aria-labelledby="editor-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <div className="hb-row">
        <small>Commissioner · Preview only</small>
        <button disabled={saving} aria-label="Close editor" onClick={close}>
          ×
        </button>
      </div>
      <h2 id="editor-heading">
        {draft ? "Confirm change" : entry ? "Hall of Fame" : "Review title"}
      </h2>
      {title && (
        <p>
          {title.year} · {trophyLabel(title)} · {title.winner} {title.score} vs{" "}
          {title.loser}
        </p>
      )}
      {changed && (
        <p role="alert">
          The register changed. Close this form and review the latest saved
          entries.
        </p>
      )}
      {draft ? (
        <>
          <h3>{target}</h3>
          {draft.action === "save" && draft.entry.note && (
            <blockquote>{draft.entry.note}</blockquote>
          )}
          <p>
            Only the private preview register changes. No Discord announcement
            will be sent.
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="hb-row">
            <button
              disabled={saving}
              onClick={() => {
                review(null);
                warn("");
              }}
            >
              Back
            </button>
            <button
              disabled={saving || changed}
              className="lg-primary"
              onClick={commit}
            >
              {saving ? "Saving…" : "Confirm and save"}
            </button>
          </div>
        </>
      ) : (
        <>
          {title && (
            <>
              <p>
                Current credit · {title.coach || "Unassigned"} · {title.basis}
              </p>
              {title.evidence.map((e) => (
                <div className="lg-source" key={e.name}>
                  {e.reason} · {e.name}
                </div>
              ))}
            </>
          )}
          <label>
            Coach
            <select
              aria-label="Coach"
              disabled={!!entry?.name}
              value={coach}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">
                {title ? "Hold without credit" : "Select coach"}
              </option>
              {names
                .filter(
                  (n) =>
                    title ||
                    entry?.name === n ||
                    !data.hall.some((h) => h.name === n),
                )
                .map((n) => (
                  <option key={n}>{n}</option>
                ))}
              {existing && !names.includes(existing.name) && (
                <option>{existing.name}</option>
              )}
            </select>
          </label>
          {entry && (
            <>
              <label>
                Class year
                <select
                  aria-label="Class year"
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                >
                  {Array.from({ length: data.season - 2026 + 1 }, (_, i) => (
                    <option key={i}>{data.season - i}</option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(e) => decide(e.target.value as Plaque["status"])}
                >
                  <option value="nominee">Nominee</option>
                  <option value="inducted">Inducted</option>
                </select>
              </label>
              <label>
                Tribute · {note.length}/360
                <textarea
                  maxLength={360}
                  value={note}
                  onChange={(e) => write(e.target.value)}
                  placeholder="A signature win, title run or contribution to Genesis"
                  rows={4}
                />
              </label>
            </>
          )}
          <div className="hb-row">
            {existing ? (
              <button
                disabled={changed}
                onClick={() =>
                  review({ ...meta, action: "remove", name: existing.name })
                }
              >
                Remove entry
              </button>
            ) : title?.manual ? (
              <button
                disabled={changed}
                onClick={() =>
                  review({ ...meta, action: "reset", id: title.id })
                }
              >
                Restore automatic
              </button>
            ) : (
              <button onClick={close}>Cancel</button>
            )}
            <button
              className="lg-primary"
              disabled={changed || (!title && !coach)}
              onClick={() =>
                review(
                  title
                    ? {
                        ...meta,
                        action: "credit",
                        id: title.id,
                        coach: coach || null,
                      }
                    : {
                        ...meta,
                        action: "save",
                        entry: {
                          name: coach,
                          classYear: year,
                          status,
                          note: note.trim(),
                        },
                      },
                )
              }
            >
              Review change →
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
