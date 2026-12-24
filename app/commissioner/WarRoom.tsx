"use client";
import { useMemo, useState } from "react";
import { RecruitStars } from "@/components/RecruitStars";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { browserSession } from "@/lib/supabaseClient";
import {
  byRank,
  priority,
  regions,
  type Change,
  type WarData,
} from "@/lib/warRoom";
import "./warRoom.css";
import ThreeStarBoard from "./ThreeStarBoard";
import ScoutDesk from "./ScoutDesk";
import { evaluate } from "@/lib/scoutModel";
import { Brief, Forecast, Metrics, lenses, type Lens } from "./WarBrief";
import { assess, group, signed, type Rated as Target } from "@/lib/warIntel";

const endpoint = "/api/genesis/war-room";
const views = {
  pipeline: ["Pipelines", (r: Target) => r.pipeline],
  quiet: ["Quiet races", (r: Target) => r.open && r.quiet],
  baylor: ["Lists Baylor", (r: Target) => r.baylor !== null],
  none: ["No offers", (r: Target) => r.offer === "none"],
  saved: ["Pinned", (r: Target) => r.pin],
  all: ["National", () => true],
} as const;
type View = keyof typeof views;
const initial = {
  view: "pipeline" as View,
  query: "",
  position: "",
  stage: "",
  order: "score",
  lens: "" as Lens | "",
  unit: "",
  id: null as number | null,
  five: false,
  match: false,
  pipelineOnly: false,
};
export default function WarRoom({ account }: { account: string }) {
  const {
    result: d,
    refresh,
    replace,
    busy,
    error,
    login,
  } = useCommissionerFeed<WarData>(endpoint);
  const [scoutId, selectScout] = useState<number | null>(null);
  const [tab, switchTab] = useState<"report" | "board" | "depth" | "scout">(
    "report",
  );
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState("");
  const [f, filter] = useState(initial);
  const [limit, show] = useState(25);
  const change = (patch: Partial<typeof initial>) => {
    filter({ ...f, id: null, ...patch });
    show(25);
  };
  const locked = saving || busy || !!issue;
  async function save(edit: Change) {
    if (!d || locked) return;
    setSaving(true);
    try {
      const session = await browserSession();
      if (!session || session.user.id !== account) throw Error();
      const res = await fetch(endpoint, {
        method: "PUT",
        cache: "no-store",
        headers: {
          Authorization: "Bearer " + session.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          year: d.year,
          week: d.week,
          revision: d.revision,
          edit,
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        setIssue(out.error || "Save failed. Refresh and retry.");
        return;
      }
      replace({ ...d, notes: out.notes, revision: out.revision });
      if (edit.kind === "scout" || edit.kind === "pin") void refresh();
    } catch {
      setIssue("Could not confirm the save. Refresh before trying again.");
    } finally {
      setSaving(false);
    }
  }
  const rows = useMemo(() => (d ? evaluate(assess(d), d) : []), [d]);
  const board = (patch: Partial<typeof initial>) => {
    switchTab("board");
    change({ ...initial, view: "all", ...patch });
    requestAnimationFrame(() =>
      document.getElementById("wi-tabs")?.scrollIntoView({ block: "start" }),
    );
  };
  const openLens = (lens: Lens) =>
    board({
      lens,
      order:
        lens === "pace"
          ? "pace"
          : lens === "win"
            ? "eta"
            : lens === "nil"
              ? "saving"
              : lens === "cut"
                ? "loss"
                : "score",
    });
  const opts = (key: "pos" | "stage") =>
    [...new Set(rows.map((r) => r[key]))]
      .sort()
      .map((v) => <option key={v}>{v}</option>);
  const query = f.query.toLowerCase().trim();
  const shown = rows
    .filter(
      (r) =>
        (f.id === null || r.id === f.id) &&
        (!f.unit || group(r.pos) === f.unit) &&
        (!f.lens || lenses[f.lens][1](r)) &&
        views[f.view][1](r) &&
        (!f.five || r.stars === 5) &&
        (!f.match || r.tier > 0) &&
        (!f.pipelineOnly || r.pipeline) &&
        (!f.position || r.pos === f.position) &&
        (!f.stage || r.stage === f.stage) &&
        (!query ||
          [
            r.name,
            r.home,
            r.state,
            r.region,
            r.archetype,
            r.deal,
            ...r.schools.map((x) => x.name),
          ]
            .join(" ")
            .toLowerCase()
            .includes(query)),
    )
    .sort(
      f.order === "talent"
        ? (a, b) => b.talent - a.talent
        : f.order === "acquisition"
          ? (a, b) => b.acquisition - a.acquisition
          : f.order === "valueScore"
            ? (a, b) => b.valueScore - a.valueScore
            : f.order === "score"
              ? (a, b) => b.score - a.score
              : f.order === "pace"
                ? (a, b) => (b.pace ?? -Infinity) - (a.pace ?? -Infinity)
                : f.order === "loss"
                  ? (a, b) => (a.pace ?? Infinity) - (b.pace ?? Infinity)
                  : f.order === "eta"
                    ? (a, b) => (a.eta ?? Infinity) - (b.eta ?? Infinity)
                    : f.order === "saving"
                      ? (a, b) =>
                          (b.value?.saving ?? -Infinity) -
                          (a.value?.saving ?? -Infinity)
                      : f.order === "need"
                        ? (a, b) => (b.depth?.need ?? 0) - (a.depth?.need ?? 0)
                        : f.order === "rank"
                          ? byRank
                          : f.order === "tier"
                            ? (a, b) => b.tier - a.tier || byRank(a, b)
                            : priority,
    );
  return (
    <section className="wr" aria-label="Recruiting War Room">
      <header>
        <div>
          <small>Commissioner only · Baylor</small>
          <h2>Recruiting War Room</h2>
          {d && (
            <p>
              {d.year} · {d.label} · 3★ – 5★ uncommitted
            </p>
          )}
        </div>
        <button
          aria-label="Refresh board"
          disabled={busy || saving}
          onClick={() => {
            setIssue("");
            void refresh();
          }}
        >
          <span>{busy ? "Checking…" : "Refresh"}</span> ↻
        </button>
      </header>
      {login && <p role="alert">Sign in again to view your board.</p>}
      {(issue || error) && <p role="alert">{issue || error}</p>}
      {d && (
        <>
          {d.stale && (
            <p role="alert">
              Recruiting ({d.label}), Dynasty ({d.current}) and the league room
              are out of sync. The weekly plan and offer checks are paused.
            </p>
          )}
          {d.intel?.warnings.length ? (
            <p role="status">{d.intel.warnings.join(" · ")}</p>
          ) : null}
          <div id="wi-tabs" className="wi-tabs">
            {(["report", "board", "scout", "depth"] as const).map((k) => (
              <button
                key={k}
                aria-pressed={tab === k}
                onClick={() => {
                  switchTab(k);
                  if (k === "scout") selectScout(null);
                  if (k === "board") change(initial);
                }}
              >
                {k === "report"
                  ? "Weekly plan"
                  : k === "board"
                    ? "Recruits"
                    : k === "scout"
                      ? "Scouting"
                      : "Roster"}
              </button>
            ))}
          </div>
          {tab === "scout" &&
            (d.stale ? (
              <p>Scouting paused until the weeks align.</p>
            ) : (
              <ScoutDesk
                key={d.period}
                d={d}
                rows={rows}
                initial={scoutId}
                account={account}
                board={(id) => board({ id })}
                locked={locked}
                save={save}
              />
            ))}
          {tab === "report" && !d.stale && (
            <>
              <ThreeStarBoard
                key={d.period}
                rows={rows}
                data={d}
                race={(id) => board({ id })}
                scout={(id) => {
                  selectScout(id);
                  switchTab("scout");
                  requestAnimationFrame(() =>
                    document
                      .getElementById("wi-tabs")
                      ?.scrollIntoView({ block: "start" }),
                  );
                }}
              />
              <Brief
                rows={rows}
                data={d}
                open={openLens}
                focus={(id) => board({ id })}
              />
            </>
          )}
          {tab === "depth" && (
            <Forecast data={d} find={(unit) => board({ unit })} />
          )}
          <details className="wr-settings">
            <summary>Pipeline tiers &amp; ranking guide</summary>
            <p>
              Starting tiers from{" "}
              <a
                href="https://collegefootball.gg/pipelines/baylor/"
                rel="noreferrer"
                target="_blank"
              >
                CollegeFootball.gg
              </a>
              . Adjust for your coach boosts. Choose a region on a recruit to
              apply it to everyone from that hometown. TX, FL and GA stay
              provisional until assigned.
            </p>
            <p>
              Opportunity points out of 100 · Competition 30, momentum 25,
              pipeline 20, grade advantage 10, need 10 and NIL 5. Missing
              signals get middle values. Confirm split-state regions for more
              accurate scores. This is a ranking, not a signing probability.
            </p>
            <p>
              NIL compares the closest national ranks among uncommitted peers
              with the same stars and position, falling back to the position
              group. Requires 3–8 positive asks. Momentum compares weekly
              influence gains. Hours and scholarship offers require in-game
              checks.
            </p>
            <div className="wr-grid">
              {regions.map(([name, , base]) => (
                <label key={name}>
                  {name}
                  <select
                    disabled={locked}
                    value={d.notes.tiers[name] ?? base}
                    onChange={(e) =>
                      void save({
                        kind: "tier",
                        region: name,
                        value: Number(e.target.value),
                      })
                    }
                  >
                    {[5, 4, 3, 2, 1, 0].map((n) => (
                      <option key={n} value={n}>
                        {n ? "Tier " + n : "Off"}
                        {base === n ? " · Base" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <p>
              Priority puts your zero-offer checks first, followed by unchecked
              recruits, then those with offers. Within each group it favors open
              stages, quiet rivals, Baylor interest, stars, pipeline tier and
              national rank.
            </p>
            <p>
              Quiet races are open recruits with no positive weekly gain from
              any listed rival. Missing rival data never counts as quiet. Pins
              and settings save privately for this season. Offer checks reset
              each week.
            </p>
          </details>
          {tab === "board" && (
            <>
              {(f.id !== null || f.unit) && (
                <div className="wi-filter">
                  <b>{f.unit ? f.unit + " recruits" : "Selected recruit"}</b>
                  <button onClick={() => board({})}>All recruits</button>
                </div>
              )}
              <div className="wr-views">
                {(Object.keys(views) as View[]).map((k) => (
                  <button
                    key={k}
                    aria-pressed={f.view === k}
                    onClick={() => change({ ...initial, view: k })}
                  >
                    {views[k][0]} <b>{rows.filter(views[k][1]).length}</b>
                  </button>
                ))}
              </div>
              <div className="wi-filter">
                <select
                  aria-label="Recruiting insight"
                  value={f.lens}
                  onChange={(e) =>
                    e.target.value
                      ? openLens(e.target.value as Lens)
                      : board({})
                  }
                >
                  <option value="">All recruiting insights</option>
                  {(Object.keys(lenses) as Lens[]).map((k) => (
                    <option key={k} value={k}>
                      {lenses[k][0]} · {rows.filter(lenses[k][1]).length}
                    </option>
                  ))}
                </select>
                {f.lens && <p>{lenses[f.lens][2]}</p>}
              </div>
              <div className="wr-controls">
                <input
                  type="search"
                  aria-label="Search prospects"
                  placeholder="Name, region, school, archetype…"
                  value={f.query}
                  onChange={(e) => change({ query: e.target.value })}
                />
                <select
                  aria-label="Position"
                  value={f.position}
                  onChange={(e) => change({ position: e.target.value })}
                >
                  <option value="">Position</option>
                  {opts("pos")}
                </select>
                <select
                  aria-label="Stage"
                  value={f.stage}
                  onChange={(e) => change({ stage: e.target.value })}
                >
                  <option value="">Stage</option>
                  {opts("stage")}
                </select>
                <select
                  aria-label="Sort by"
                  value={f.order}
                  onChange={(e) => change({ order: e.target.value })}
                >
                  <option value="score">Opportunity</option>
                  <option value="talent">Talent</option>
                  <option value="acquisition">Acquisition</option>
                  <option value="valueScore">Value</option>
                  <option value="pace">Gaining</option>
                  <option value="loss">Losing</option>
                  <option value="eta">Catch-up</option>
                  <option value="saving">NIL value</option>
                  <option value="need">Need</option>
                  <option value="priority">Priority</option>
                  <option value="rank">Rank</option>
                  <option value="tier">Tier</option>
                </select>
              </div>
              <div className="wr-checks">
                <label>
                  <input
                    type="checkbox"
                    checked={f.five}
                    onChange={(e) => change({ five: e.target.checked })}
                  />
                  5★ only
                </label>
                {f.view !== "pipeline" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={f.pipelineOnly}
                      onChange={(e) =>
                        change({ pipelineOnly: e.target.checked })
                      }
                    />
                    Pipelines only
                  </label>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={f.match}
                    onChange={(e) => change({ match: e.target.checked })}
                  />
                  Known tiers only
                </label>
                <b role="status">
                  {saving ? "Saving…" : shown.length + " matches"}
                </b>
              </div>
              <p className="wr-help">
                {f.view === "quiet" &&
                  "No listed rival gained influence this week. "}
                Check offers in-game and record them here. Dynasty only reports
                school interest.
              </p>
              {!shown.length && (
                <p className="wr-empty">
                  {f.view === "none"
                    ? "No zero-offer checks match this view. Choose “No offers” on a recruit after checking in-game."
                    : f.view === "saved"
                      ? "No pinned recruits match this view. Use Pin to build your shortlist."
                      : "No matching prospects."}{" "}
                  <button onClick={() => change({ ...initial, view: "all" })}>
                    Show national board
                  </button>
                </p>
              )}
              {shown.slice(0, limit).map((r) => (
                <article key={r.id}>
                  <details
                    key={String(f.id)}
                    open={f.id === r.id ? true : undefined}
                  >
                    <summary>
                      <span className="wr-rank">
                        <RecruitStars stars={r.stars} />
                        <b>{r.rank ? "#" + r.rank : "—"}</b>
                      </span>
                      <span>
                        <strong>{r.name}</strong>
                        <span className="wr-sub">
                          {r.pos} ·{" "}
                          {[r.home, r.state].filter(Boolean).join(", ")} ·{" "}
                          {r.stage}
                        </span>
                      </span>
                      <span className="wr-tags">
                        {!d.stale && (
                          <em className="wi-score">{r.score}/100</em>
                        )}
                        {r.reopened && (
                          <em>{r.reopened.fresh ? "New · " : ""}Reopened</em>
                        )}
                        {r.hidden && <em>Hidden</em>}
                        {r.cut && <em className="wi-risk">Review hours</em>}
                        {r.pace !== null && !d.stale && (
                          <em className={r.pace < 0 ? "wi-risk" : ""}>
                            {signed(r.pace)} / wk
                          </em>
                        )}
                        {r.eta !== null && !d.stale && <em>~{r.eta} wk</em>}
                        {r.bargain && <em>NIL −{r.value!.saving}%</em>}
                        {r.userSchools.length > 0 && (
                          <em>
                            {r.userSchools.map((s) => s.name).join(" · ")} ·
                            User
                          </em>
                        )}
                        {r.pitch && (
                          <em>
                            {r.deal} {r.pitch.ours}
                          </em>
                        )}
                        {r.tier > 0 ? (
                          <em>
                            T{r.tier} · {r.region}
                          </em>
                        ) : r.possible ? (
                          <em className="wr-possible">
                            Check {r.state} region
                          </em>
                        ) : null}
                        {r.baylor !== null && <em>Baylor #{r.baylor}</em>}
                        {r.open && r.quiet && <em>Quiet</em>}
                        {r.offer !== "unknown" && (
                          <em>
                            {r.offer === "none" ? "No offers" : "Has offers"}
                          </em>
                        )}
                      </span>
                    </summary>
                    <div className="wr-detail">
                      {!d.stale && (
                        <>
                          <button
                            onClick={() => {
                              selectScout(r.id);
                              switchTab("scout");
                              document
                                .getElementById("wi-tabs")
                                ?.scrollIntoView();
                            }}
                          >
                            Scout · Talent {r.talent} / Acquisition{" "}
                            {r.acquisition} / Value {r.valueScore} →
                          </button>
                          <Metrics r={r} />
                        </>
                      )}
                      <p>
                        {[
                          r.archetype,
                          r.positionRank > 0
                            ? r.pos + " #" + r.positionRank
                            : "",
                          r.deal ? "Dealbreaker · " + r.deal : "",
                        ]
                          .filter(Boolean)
                          .join("  /  ")}
                      </p>
                      <div className="wr-grid">
                        <label>
                          In-game offer check
                          <select
                            disabled={locked || d.stale}
                            value={r.offer}
                            onChange={(e) =>
                              void save({
                                kind: "offer",
                                id: r.id,
                                period: d.period,
                                value: e.target.value as Target["offer"],
                              })
                            }
                          >
                            <option value="unknown">Unknown</option>
                            <option value="none">No offers</option>
                            <option value="some">Has offers</option>
                          </select>
                        </label>
                        {r.town && (
                          <label>
                            Region for {r.home}, {r.state}
                            <select
                              value={r.region || ""}
                              disabled={locked}
                              onChange={(e) =>
                                void save({
                                  kind: "town",
                                  town: r.town,
                                  value: e.target.value,
                                })
                              }
                            >
                              <option value="">Check region</option>
                              {regions
                                .filter(([, st]) => st === r.state)
                                .map(([name]) => (
                                  <option key={name}>{name}</option>
                                ))}
                              <option value="Outside">Outside pipelines</option>
                            </select>
                          </label>
                        )}
                      </div>
                      {r.schools.length ? (
                        <table>
                          <thead>
                            <tr>
                              <th>Top schools</th>
                              {r.pitch && <th>Grade</th>}
                              <th>Influence</th>
                              <th>This week</th>
                            </tr>
                          </thead>
                          <tbody>
                            {r.schools.map((s, i) => (
                              <tr
                                key={i}
                                className={i + 1 === r.baylor ? "wr-us" : ""}
                              >
                                <td>
                                  {i + 1}. {s.name || "Unknown"}
                                  {r.userSchools.includes(s) ? " · User" : ""}
                                </td>
                                {r.pitch && (
                                  <td>
                                    {i + 1 === r.baylor
                                      ? r.pitch.ours
                                      : r.pitch.rivals[s.name] || "—"}
                                  </td>
                                )}
                                <td>{s.influence ?? "—"}</td>
                                <td>{signed(s.gain)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <p>School interest unavailable.</p>
                      )}
                    </div>
                  </details>
                  <button
                    className="wr-pin"
                    aria-label={(r.pin ? "Unpin " : "Pin ") + r.name}
                    aria-pressed={r.pin}
                    disabled={locked}
                    onClick={() =>
                      void save({ kind: "pin", id: r.id, value: !r.pin })
                    }
                  >
                    {r.pin ? "Pinned" : "Pin"}
                  </button>
                </article>
              ))}
              {shown.length > limit && (
                <button className="wr-more" onClick={() => show(limit + 25)}>
                  Show {Math.min(25, shown.length - limit)} more
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
