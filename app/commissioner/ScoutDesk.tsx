"use client";
import { useMemo, useState } from "react";
import {
  attributes,
  letters,
  parseCard,
  validCard,
  type Card,
} from "@/lib/scoutCard";
import {
  cohort,
  evaluate,
  nilEstimate,
  sell,
  suggest,
  visit,
  type Scout,
} from "@/lib/scoutModel";
import type { Change, WarData } from "@/lib/warRoom";
import type { Entry, Log } from "@/lib/scoutLog";
import { browserSession } from "@/lib/supabaseClient";
import { signed } from "@/lib/warIntel";
import { norm } from "@/lib/scouting";

type Actions = {
  d: WarData;
  rows: Scout[];
  locked: boolean;
  save: (edit: Change) => Promise<void>;
};
const views = {
  "3★ Gem Hunter": (r: Scout) =>
    r.stars === 3 &&
    r.yearType === "HS" &&
    r.reachable &&
    r.card.tag !== "Bust",
  Overlooked: (r: Scout) => r.overlooked,
  "Athletic outliers": (r: Scout) => r.flags.length > 0,
  "Instant commit": (r: Scout) => r.instant,
  "Hidden 5★": (r: Scout) => r.watch,
  "Cutoff alerts": (r: Scout) => !!r.alert?.risk && (!!r.baylor || r.pin),
  "My board": (r: Scout) => r.pin,
  Everyone: () => true,
};
type Filter = keyof typeof views;
const tip: Record<Filter, string> = {
  "3★ Gem Hunter":
    "Available high school threes, excluding known busts. Start with favorable races, then compare Playing Time before scouting. Only mark a gem after checking in-game.",
  Overlooked:
    "Open with at most one rival gaining, complete listed gains and no known grade warning. Verify scholarships in-game.",
  "Athletic outliers":
    "Top tenth for size at the same position (10+ prospects), exceptional scouted attributes or 95+ physical ratings. Size alone adds no talent points.",
  "Instant commit":
    "Baylor leads among high school recruits. Check the first offer and meet the in-game ask. Prestige can still prevent a roll.",
  "Hidden 5★":
    "Four-star high school players ranked 33–34 may have been generated at a higher tier. This is a scouting lead only.",
  "Cutoff alerts":
    "Baylor is at risk now or next week at the current pace. Open → Top 5 → Top 3 → lead. Timing varies by recruit.",
  "My board":
    "Your pinned prospects. Select one to compare peers or plan visits.",
  Everyone:
    "All available three- to five-star high school and junior college recruits.",
};
const options = (a: string[]) => a.map((v) => <option key={v}>{v}</option>);
const gradeOptions = (
  <>
    <option value="">Unknown</option>
    {options([...letters].reverse())}
  </>
);
function Scores({
  r,
}: {
  r: Pick<Entry, "talent" | "acquisition" | "valueScore">;
}) {
  return (
    <span className="sc-scores">
      {[
        ["Talent", r.talent],
        ["Acquisition", r.acquisition],
        ["Value", r.valueScore],
      ].map(([k, v]) => (
        <span key={k}>
          <small>{k}</small>
          <strong>{v}</strong>
        </span>
      ))}
    </span>
  );
}
function label(r: Scout) {
  return [
    r.pos,
    r.stars + "★",
    r.archetype,
    r.state,
    r.baylor ? "Baylor #" + r.baylor : r.stage,
    r.card.pt && "PT " + r.card.pt,
    r.card.tag,
    r.check && "Check dealbreaker",
  ]
    .filter(Boolean)
    .join(" · ");
}
const sorts = {
  valueScore: "Value",
  talent: "Talent",
  acquisition: "Acquisition",
} as const;
export default function ScoutDesk({
  initial,
  account,
  board,
  ...props
}: Actions & {
  initial: number | null;
  account: string;
  board: (id: number) => void;
}) {
  const { d, rows } = props;
  const [filter, setFilter] = useState<Filter>(
    initial === null ? "3★ Gem Hunter" : "Everyone",
  );
  const [find, search] = useState("");
  const [pos, position] = useState("");
  const [sort, order] = useState<keyof typeof sorts>("valueScore");
  const [size, show] = useState(20);
  const [id, pick] = useState(initial);
  const [history, archive] = useState(false);
  const [pipeline, restrict] = useState(false);
  const current = rows.find((r) => r.id === id);
  const list = rows
    .filter(
      (r) =>
        views[filter](r) &&
        (!pos || r.pos === pos) &&
        (!pipeline || r.pipeline) &&
        [r.name, r.home, r.state, r.archetype, r.pos, r.region, r.rank]
          .join(" ")
          .toLowerCase()
          .includes(find.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(filter === "Instant commit") * (+b.ready - +a.ready) ||
        b[sort] - a[sort] ||
        b.talent - a.talent,
    );
  function choose(k: number | null) {
    pick(k);
    requestAnimationFrame(() =>
      document.getElementById("wi-tabs")?.scrollIntoView(),
    );
  }
  if (history)
    return <History d={d} account={account} back={() => archive(false)} />;
  if (current)
    return (
      <Profile
        {...props}
        key={current.id + "-" + d.revision}
        r={current}
        pick={choose}
        board={board}
      />
    );
  return (
    <div className="sc">
      <div className="wi-head">
        <div>
          <small>Private • {d.label}</small>
          <h3>Scouting intelligence</h3>
        </div>
        <button onClick={() => archive(true)}>Class history →</button>
      </div>
      <p>
        Choose a recruit for screenshots, Playing Time, NIL, Hard Sell and
        visits.
      </p>
      <div className="sc-views">
        {(Object.keys(views) as Filter[]).map((v) => (
          <button
            key={v}
            aria-pressed={filter === v}
            onClick={() => {
              setFilter(v);
              show(20);
            }}
          >
            {v}
            <b>{rows.filter(views[v]).length}</b>
          </button>
        ))}
      </div>
      <p>{tip[filter]}</p>
      <div className="wr-grid">
        <input
          type="search"
          placeholder="Name, town, archetype…"
          aria-label="Search scouting"
          value={find}
          onChange={(e) => search(e.target.value)}
        />
        <select
          value={pos}
          aria-label="Scouting position"
          onChange={(e) => position(e.target.value)}
        >
          <option value="">All positions</option>
          {options([...new Set(rows.map((r) => r.pos))].sort())}
        </select>
        <select
          aria-label="Rank by"
          value={sort}
          onChange={(e) => order(e.target.value as keyof typeof sorts)}
        >
          {Object.entries(sorts).map(([k, v]) => (
            <option key={k} value={k}>
              Sort by {v}
            </option>
          ))}
        </select>
      </div>
      <div className="wi-head">
        <label>
          <input
            type="checkbox"
            checked={pipeline}
            onChange={() => restrict(!pipeline)}
          />{" "}
          Baylor pipelines incl. provisional
        </label>
        <small>{list.length} matches</small>
      </div>
      {list.slice(0, size).map((r) => (
        <button key={r.id} className="sc-row" onClick={() => choose(r.id)}>
          <span>
            <strong>
              {r.pin ? "★ " : ""}
              {r.name}
            </strong>
            <span className="wr-sub">{label(r)}</span>
            <small>
              {[
                filter === "Cutoff alerts" && r.alert?.text,
                filter === "Instant commit" &&
                  (r.ready ? "First offer prepared" : "Verify offer"),
                ...r.flags,
                r.tier ? "Tier " + r.tier : r.possible ? "Verify region" : "",
                r.known ? r.active + " rivals gaining" : "",
                r.ask ? "NIL " + r.ask : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </span>
          <Scores r={r} />
        </button>
      ))}
      {!list.length && (
        <p>No matches this week. Try Everyone or clear filters.</p>
      )}
      {size < list.length && (
        <button onClick={() => show(size + 20)}>More recruits</button>
      )}
    </div>
  );
}

async function readImage(file: File) {
  if (file.size > 16000000) throw Error();
  const { createWorker } = await import("tesseract.js");
  const root = location.origin + "/ocr6";
  const worker = await createWorker("eng", 1, {
    workerPath: root + "/worker.min.js",
    corePath: root + "/core.js",
    langPath: root,
    workerBlobURL: false,
    cacheMethod: "none",
  });
  try {
    const image = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    const scale = Math.min(2, 2200 / Math.max(image.width, image.height));
    canvas.width = image.width * scale;
    canvas.height = image.height * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.filter = "grayscale(1) contrast(1.3)";
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    await worker.setParameters({
      tessedit_pageseg_mode: "11" as import("tesseract.js").PSM,
    });
    return (await worker.recognize(canvas)).data.text;
  } finally {
    await worker.terminate();
  }
}
const panels = ["Scout", "Playing Time", "NIL & offer", "Hard Sell", "Visits"];
const motivations = [
  "Academic Prestige",
  "Athletic Facilities",
  "Brand Exposure",
  "Campus Lifestyle",
  "Championship Contender",
  "Coach Prestige",
  "Coach Stability",
  "Conference Prestige",
  "Playing Style",
  "Playing Time",
  "Program Tradition",
  "Pro Potential",
  "Proximity to Home",
  "Stadium Atmosphere",
];
const num = (s: string) => (s === "" ? null : Number(s));
function Profile({
  r,
  rows,
  d,
  locked,
  save,
  pick,
  board,
}: Actions & {
  r: Scout;
  pick: (id: number | null) => void;
  board: (id: number) => void;
}) {
  const [tab, open] = useState(panels[0]);
  const [c, set] = useState(r.card);
  const [scan, status] = useState("");
  const [text, raw] = useState("");
  const [working, wait] = useState(false);
  const edit = (p: Partial<Card>) => set((v) => ({ ...v, ...p }));
  const changed = JSON.stringify(r.card) !== JSON.stringify(c);
  const current = useMemo(
    () =>
      evaluate(rows, {
        ...d,
        notes: { ...d.notes, cards: { ...d.notes.cards, [r.id]: c } },
      }).find((x) => x.id === r.id)!,
    [rows, d, r, c],
  );
  const peers = rows
    .filter((x) => x.id !== r.id && cohort(x) === cohort(r))
    .sort((a, b) => letters.indexOf(b.card.pt) - letters.indexOf(a.card.pt));
  const [selected, select] = useState<number[]>(() =>
    suggest(r, rows).map((x) => x.id),
  );
  const group = selected
    .map((id) => rows.find((x) => x.id === id)!)
    .filter(Boolean);
  const boosts = visit(group.map((x) => x.pos));
  const ask = current.ask;
  const hard = sell(c, r.tier);
  function gradeFor(name: string) {
    if (name === "Playing Time") return c.pt;
    if (norm(name) === norm(r.deal)) return r.pitch?.ours || "";
    return (
      Object.entries(d.schoolGrades || {}).find(
        ([k]) => norm(k) === norm(name),
      )?.[1] || ""
    );
  }
  function parse(s: string) {
    const patch = parseCard(s);
    edit({ ...patch, ratings: { ...c.ratings, ...patch.ratings } });
    status(
      "Review " +
        Object.keys(patch.ratings).length +
        " ratings and all recognized text. Confirm icon-only gems and abilities manually.",
    );
  }
  async function scanFile(file: File) {
    wait(true);
    status("Reading locally…");
    raw("");
    try {
      const t = await readImage(file);
      raw(t);
      parse(t);
    } catch {
      status(
        "Image unreadable. Try a cropped PNG or JPEG under 16 MB, or enter ratings below.",
      );
    } finally {
      wait(false);
    }
  }
  const pt = (
    <label>
      Playing Time grade
      <select value={c.pt} onChange={(e) => edit({ pt: e.target.value })}>
        {gradeOptions}
      </select>
    </label>
  );
  return (
    <div className="sc">
      <div className="wi-head">
        <button disabled={working || changed} onClick={() => pick(null)}>
          ← Results
        </button>
        <button disabled={working || changed} onClick={() => board(r.id)}>
          Full race &amp; pipeline →
        </button>
      </div>
      <div className="sc-bar">
        <div>
          <small>
            #{r.rank} · {r.yearType} · {r.home}, {r.state}
          </small>
          <h3>{r.name}</h3>
          <p>{label(current)}</p>
          <p>
            {r.height
              ? Math.floor(r.height / 12) + "′ " + (r.height % 12) + "″ "
              : ""}
            {r.weight ? r.weight + " lb" : ""} ·{" "}
            {r.region || (r.possible ? "Verify pipeline" : "Outside pipelines")}
          </p>
        </div>
        <Scores r={current} />
      </div>
      {current.flags.length > 0 && <small>{current.flags.join(" · ")}</small>}
      {current.alert && (
        <p className={current.alert.risk ? "sc-alert" : ""}>
          {current.alert.text}
        </p>
      )}
      <p>
        {r.deal &&
          "Dealbreaker · " + r.deal + " " + (r.pitch?.ours || "") + "  "}
        {current.check && "Check eligibility in-game. Grade may be too low."}
      </p>
      <details>
        <summary>How these scores work</summary>
        <p>
          Rankings out of 100. Talent starts at {r.seed} for {r.stars}★. Playing
          Time {signed(current.comparison)}, comparable scouted ratings{" "}
          {signed(current.skill)}, gem or bust {signed(current.gem)}. Unobserved
          signals add zero. Talent estimates upside, not OVR or gem probability.
        </p>
        <p>
          Acquisition uses rival activity, momentum, pipeline, grades and Baylor
          rank. Cut risk costs 10 points and a potential grade lock costs 25.
          Unlisted after Open scores zero.
        </p>
        <p>
          Value weights talent 42%, acquisition 28%, peer NIL affordability 12%,
          hours efficiency 10% and depth need 8%. Missing cost and hours use
          midpoint estimates. Grades and scouting predictions are heuristics.
        </p>
      </details>
      <div className="sc-actions">
        <button
          disabled={locked || working || changed}
          onClick={() => void save({ kind: "pin", id: r.id, value: !r.pin })}
        >
          {r.pin ? "Unpin" : "Pin recruit"}
        </button>
        <button
          className="sc-save"
          disabled={!changed || locked || working || !validCard(c)}
          onClick={() => void save({ kind: "scout", id: r.id, value: c })}
        >
          {changed ? "Save scouting" : "Up to date"}
        </button>
        {changed && (
          <button disabled={locked || working} onClick={() => set(r.card)}>
            Discard
          </button>
        )}
      </div>
      {changed && (
        <p role="status">
          {validCard(c)
            ? "Unsaved preview · Save before leaving this recruit."
            : "Check numeric fields and grades before saving."}
        </p>
      )}
      <div className="sc-actions">
        {panels.map((p) => (
          <button key={p} aria-pressed={p === tab} onClick={() => open(p)}>
            {p}
          </button>
        ))}
      </div>
      <fieldset className="sc-body" disabled={locked || working}>
        {tab === "Scout" && (
          <>
            <h4>Scouting screenshot</h4>
            <p>
              Crop to one player’s ratings or grade. The image stays on this
              device. Review before saving.
            </p>
            <input
              type="file"
              accept="image/*"
              aria-label="Read screenshot"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void scanFile(file);
                e.target.value = "";
              }}
            />
            <p role="status">{scan}</p>
            <details>
              <summary>Recognized text or paste from Photos</summary>
              <textarea
                aria-label="Screenshot text"
                value={text}
                onChange={(e) => raw(e.target.value)}
              />
              <button disabled={!text} onClick={() => parse(text)}>
                Read text
              </button>
            </details>
            <div className="wr-grid">
              {pt}
              <label>
                Scouting result
                <select
                  value={c.tag}
                  onChange={(e) => edit({ tag: e.target.value })}
                >
                  <option value="">Unverified</option>
                  {options(["Gem", "Normal", "Bust"])}
                </select>
              </label>
              <label>
                Abilities
                <input
                  maxLength={240}
                  value={c.abilities}
                  onChange={(e) => edit({ abilities: e.target.value })}
                />
              </label>
            </div>
            <h4>Revealed ratings</h4>
            <p>Enter only revealed values. Leave unknowns blank.</p>
            <div className="sc-stats">
              {Object.entries(attributes).map(([k, v]) => (
                <label key={k} title={v}>
                  {k}
                  <input
                    aria-label={v}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    max="99"
                    value={c.ratings[k] ?? ""}
                    onChange={(e) => {
                      const ratings = { ...c.ratings };
                      if (e.target.value) ratings[k] = Number(e.target.value);
                      else delete ratings[k];
                      edit({ ratings });
                    }}
                  />
                </label>
              ))}
            </div>
          </>
        )}
        {tab === "Playing Time" && (
          <>
            <h4>
              Compare {r.stars}★ {r.pos} · {r.archetype} · {r.yearType}
            </h4>
            <p>
              Compare grades with the same players on your console board. Higher
              grades can indicate higher starting OVR. Ties are common and
              adding a player can trigger a Playing Time lockout.
            </p>
            <div className="wr-grid">{pt}</div>
            <p>
              {peers.length} comparable recruits ·{" "}
              {peers.filter((x) => x.card.pt).length} graded. Save, then choose
              a peer.
            </p>
            {peers.map((x) => (
              <button
                className="sc-row"
                key={x.id}
                disabled={changed}
                onClick={() => pick(x.id)}
              >
                <span>
                  {x.name} · {x.state} · #{x.rank}
                </span>
                <strong>{x.card.pt || "Add grade"}</strong>
              </button>
            ))}
          </>
        )}
        {tab === "NIL & offer" && (
          <>
            <h4>Instant commit radar</h4>
            <p>
              {current.ready
                ? "First offer prepared. Confirm in-game before offering."
                : current.instant
                  ? "Baylor leads. Verify you have never offered and meet the in-game ask."
                  : "No first-offer signal. Check Baylor’s rank, prior offers and eligibility."}{" "}
              Prestige may prevent an instant commit.
            </p>
            <div className="wr-grid">
              <label>
                Baylor offer status
                <select
                  value={c.offer}
                  onChange={(e) => edit({ offer: e.target.value })}
                >
                  <option value="">Unverified</option>
                  {options(["First offer available", "Already offered"])}
                </select>
              </label>
              {(["ask", "bid", "hours"] as const).map((k) => (
                <label key={k}>
                  {k === "ask"
                    ? "Console ask"
                    : k === "bid"
                      ? "Planned NIL"
                      : "Weekly hours"}
                  <input
                    type="number"
                    min={k === "ask" ? 1 : 0}
                    max={k === "hours" ? 100 : 1000000}
                    inputMode="numeric"
                    placeholder={k === "ask" ? String(r.nil || "Unknown") : ""}
                    value={c[k] ?? ""}
                    onChange={(e) => edit({ [k]: num(e.target.value) })}
                  />
                </label>
              ))}
            </div>
            <h4>NIL efficiency</h4>
            <p>
              Game units · Ask {ask || "unknown"} · Peer median{" "}
              {r.value?.median ?? "unavailable"}. First-week estimates before
              boosts. Confirm your program’s ask in-game. No offers are sent.
            </p>
            {ask ? (
              Array.from(
                new Set([
                  ...(c.bid === null ? [] : [c.bid]),
                  ...[0.9, 1, 1.2, 1.4, 2].map((x) => Math.round(x * ask)),
                ]),
              ).map((bid) => {
                const n = nilEstimate(ask, bid);
                return (
                  <button
                    className="sc-row"
                    key={bid}
                    aria-pressed={bid === c.bid}
                    onClick={() => edit({ bid })}
                  >
                    <span>
                      {bid} NIL · {Math.round((100 * bid) / ask)}%
                    </span>
                    <span>
                      {n === null
                        ? "Outside model"
                        : signed(n) +
                          " influence" +
                          (bid > ask
                            ? " · " +
                              ((n - 5) / (bid - ask)).toFixed(2) +
                              " per extra unit"
                            : "")}
                    </span>
                  </button>
                );
              })
            ) : (
              <p>Enter a console ask to compare bids.</p>
            )}
          </>
        )}
        {tab === "Hard Sell" && (
          <>
            <h4>Test a pitch</h4>
            <p>
              Select the three motivations on an available pitch. Verify Baylor
              grades and count red Xs in-game. Dealbreaker ·{" "}
              {r.deal || "Unknown"}
            </p>
            {[0, 1, 2].map((i) => (
              <div className="wr-grid" key={i}>
                <label>
                  Motivation {i + 1}
                  <select
                    value={c.interests[i]}
                    onChange={(e) => {
                      const interests = [...c.interests],
                        grades = [...c.grades];
                      interests[i] = e.target.value;
                      grades[i] = gradeFor(e.target.value);
                      edit({ interests, grades });
                    }}
                  >
                    <option value="">Select</option>
                    {options(motivations)}
                  </select>
                </label>
                <label>
                  Grade {i + 1}
                  <select
                    value={c.grades[i]}
                    onChange={(e) => {
                      const grades = [...c.grades];
                      grades[i] = e.target.value;
                      edit({ grades });
                    }}
                  >
                    {gradeOptions}
                  </select>
                </label>
              </div>
            ))}
            <label>
              Red Xs{" "}
              <select
                value={c.red}
                onChange={(e) => edit({ red: +e.target.value })}
              >
                {options(["0", "1", "2", "3"])}
              </select>
            </label>
            <p>
              Tier {r.tier}
              {r.possible ? " assumed until region confirmed" : ""} · 40 points
              lost per mismatch. Average across grade slots, before coaching
              boosts.
            </p>
            <strong>
              {hard === null
                ? "Enter three different motivations and grades."
                : (hard >= 50
                    ? "Hard Sell if available"
                    : "Favor Send the House") +
                  " · Hard Sell ~" +
                  hard +
                  " in 40h vs 50 in 50h"}
            </strong>
          </>
        )}
        {tab === "Visits" && (
          <>
            <h4>Visit optimizer</h4>
            <p>
              Suggested companions prioritize complementary positions in active
              shortlists. Check visit eligibility and the home date in-game.
              Estimates cover pairing bonuses only. This plan is temporary.
            </p>
            {group.map((x, i) => (
              <button
                className="sc-row"
                key={x.id}
                disabled={!i}
                onClick={() => select(selected.filter((k) => k !== x.id))}
              >
                <span>
                  {x.pos} · {x.name} {i ? "×" : ""}
                </span>
                <strong>{signed(boosts[i])}</strong>
              </button>
            ))}
            <p>
              Net pairing influence{" "}
              {signed(
                boosts.includes(null)
                  ? null
                  : boosts.reduce<number>((a, b) => a + (b || 0), 0),
              )}{" "}
              · Unknown positions show —
            </p>
            <select
              aria-label="Add visitor"
              value=""
              disabled={selected.length >= 4}
              onChange={(e) => select([...selected, +e.target.value])}
            >
              <option value="" disabled>
                Add visitor
              </option>
              {rows
                .filter((x) => !selected.includes(x.id) && x.reachable)
                .sort((a, b) => +b.pin - +a.pin || a.name.localeCompare(b.name))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.pin ? "★ " : ""}
                    {x.name} · {x.pos} · {x.stage}
                  </option>
                ))}
            </select>
            <button onClick={() => select(suggest(r, rows).map((x) => x.id))}>
              Optimize group
            </button>
          </>
        )}
      </fieldset>
    </div>
  );
}

function History({
  d,
  account,
  back,
}: {
  d: WarData;
  account: string;
  back: () => void;
}) {
  const [year, change] = useState(d.year);
  const [log, set] = useState<Log | undefined>(d.archive);
  const [busy, wait] = useState(false);
  const [query, search] = useState("");
  const [only, toggle] = useState(false);
  const [limit, show] = useState(25);
  async function load(y: number) {
    change(y);
    wait(true);
    set(undefined);
    show(25);
    try {
      if (y === d.year) return set(d.archive);
      const session = await browserSession();
      if (!session || session.user.id !== account) return;
      const r = await fetch("/api/genesis/war-room?class=" + y, {
        cache: "no-store",
        headers: { Authorization: "Bearer " + session.access_token },
      });
      if (r.ok) set((await r.json()).archive);
    } catch {
      set(undefined);
    } finally {
      wait(false);
    }
  }
  const list = Object.entries(log || {})
    .filter(
      ([, r]) =>
        (!only || r.personal) &&
        [r.name, r.pos, r.arch, r.dev, r.school, r.tag]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort(([, a], [, b]) => +b.personal - +a.personal || b.talent - a.talent);
  const signed = list.filter(([, r]) => r.school);
  const results = signed.filter(([, r]) => r.dev);
  const freshmen = signed.map(([, r]) => r.ovr).filter((x): x is number => !!x);
  return (
    <div className="sc">
      <div className="wi-head">
        <button onClick={back}>← Scouting</button>
        <h3>Class history</h3>
      </div>
      <p>
        First observed scores for each recruit, updated for pinned or evaluated
        players until signing. Refresh the board after edits to sync.
        Development appears after signing. Baylor freshman OVR uses the first
        unique name and position match next season.
      </p>
      <div className="wr-grid">
        <select
          disabled={busy}
          aria-label="Recruiting season"
          value={year}
          onChange={(e) => void load(+e.target.value)}
        >
          {options(
            Array.from({ length: Math.max(1, d.year - 2025) }, (_, i) =>
              String(d.year - i),
            ),
          )}
        </select>
        <input
          type="search"
          aria-label="Search history"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="Name, school, gem, trait…"
        />
      </div>
      <label>
        <input type="checkbox" checked={only} onChange={() => toggle(!only)} />{" "}
        Pinned or evaluated only
      </label>
      <p>
        {busy
          ? "Loading…"
          : !log
            ? "History unavailable. Refresh to retry."
            : !list.length
              ? "No tracked recruits match. Tracking starts with this release."
              : list.length +
                " tracked · " +
                signed.length +
                " signed · " +
                results.filter(([, r]) => /Star|Elite/i.test(r.dev || ""))
                  .length +
                "/" +
                results.length +
                " known traits Star or Elite" +
                (freshmen.length
                  ? " · Mean freshman OVR " +
                    (
                      freshmen.reduce((a, b) => a + b, 0) / freshmen.length
                    ).toFixed(1)
                  : "")}
      </p>
      {list.slice(0, limit).map(([id, r]) => (
        <div key={id} className="sc-row">
          <span>
            {r.name} · {r.stars}★ {r.pos}
            <p>
              {[
                r.week,
                r.tag,
                r.pt && "PT " + r.pt,
                r.school || "Awaiting result",
                r.dev,
                r.ovr && "OVR " + r.ovr,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </span>
          <Scores r={r} />
        </div>
      ))}
      {list.length > limit && (
        <button onClick={() => show(limit + 25)}>More records</button>
      )}
    </div>
  );
}
