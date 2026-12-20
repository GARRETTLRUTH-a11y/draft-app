"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { Team } from "@/components/hub/Sections";
import { GENESIS_STARTING_BANKROLL } from "@/lib/pickLedger";
import {
  place,
  addTimer,
  cutoff,
  status,
  emptyLedger,
  account,
  grade,
  offer,
  priceLabel,
  profit,
  labels,
  markets,
  outcome,
  signed,
  announcements,
  type Ledger,
  type Feed,
  type Event,
  type Offer,
  type Ticket,
} from "@/lib/sportsbook";

const num = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const stamp = (n: number | string) =>
  new Date(n).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
const selection = (o: Offer, a: string, h: string) =>
  (o.market === "total" ? "" : (o.side === "away" ? a : h) + " ") +
  priceLabel(o);
const tabs = ["Lines", "Tickets", "Standings", "Discord"] as const;
type Tab = (typeof tabs)[number];
type Slip = { game: string; pick: Offer };
function read(key: string): Ledger {
  const data = localStorage.getItem(key);
  if (!data) return emptyLedger();
  const l = JSON.parse(data);
  if (!Array.isArray(l?.tickets) || !l.timers)
    throw Error("Invalid browser ledger");
  return l;
}
export function Sportsbook() {
  const { result, busy, refresh, login, error } = useCommissionerFeed<Feed>(
    "/api/genesis/sportsbook",
  );
  if (login)
    return (
      <section className="gw-setup">
        <div className="gh-kicker">Genesis Dynasty · Preview</div>
        <h1>
          Sports<em>book</em>
        </h1>
        <p>
          Sign in as commissioner to preview this week’s PvP lines, test a
          ticket and review Discord drafts. Play credits only.
        </p>
        <Link className="gh-btn" href="/login?redirect=/sportsbook">
          Commissioner sign-in →
        </Link>
      </section>
    );
  if (!result)
    return (
      <section aria-live="polite">
        <h2>Sportsbook</h2>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="gh-btn" onClick={refresh}>
              Try again
            </button>
          </>
        ) : (
          <p>Checking Dynasty matchups…</p>
        )}
      </section>
    );
  return (
    <Board key={result.season} book={result} refresh={refresh} busy={busy} />
  );
}

function Board({
  book: b,
  refresh,
  busy,
}: {
  book: Feed;
  refresh: () => Promise<Feed | undefined>;
  busy: boolean;
}) {
  const key = "genesis:preview:sportsbook:v1:" + b.season;
  const [ledger, setLedger] = useState<Ledger | null>(() => {
    try {
      return read(key);
    } catch {
      return null;
    }
  });
  const [school, setSchool] = useState(() => {
    let preferred = "";
    try {
      preferred = localStorage.getItem("genesis:team:preview") || "";
    } catch {}
    return (
      b.schools.find((n) => n === preferred) ||
      b.schools.find((n) => n === "Baylor") ||
      b.schools[0]
    );
  });
  const [tab, setTab] = useState<Tab>("Lines");
  const [slip, setSlip] = useState<Slip | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(b.checkedAt);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const storage = (e: StorageEvent) => {
      if (!e.key || e.key === key) {
        try {
          setLedger(read(key));
        } catch {
          setLedger(null);
        }
      }
    };
    const tick = () => setNow(b.checkedAt + Math.max(0, Date.now() - start));
    const start = Date.now();
    const timer = setInterval(tick, 1000);
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("storage", storage);
      clearInterval(timer);
    };
  }, [b.checkedAt, key]);
  const l = ledger ?? emptyLedger();
  const wallet = account(b, l, school);
  const tickets = l.tickets.filter((t) => t.school === school);
  const current = b.events.filter((g) => g.week === b.week);
  const selected = slip && current.find((g) => g.id === slip.game);
  const clock = Math.max(b.checkedAt, now);
  const open = current.filter((g) => status(b, g, l, clock) === "open").length;
  function change(t: Tab) {
    setTab(t);
    setSlip(null);
    setMessage("");
  }
  function choose(game: string, pick: Offer) {
    setSlip({ game, pick });
    setMessage("");
    if (window.matchMedia("(max-width: 870px)").matches)
      requestAnimationFrame(() =>
        panel.current?.scrollIntoView({ block: "start" }),
      );
  }
  async function update(
    operation: (latest: Feed, prev: Ledger, time: number) => Ledger,
    success: string,
  ) {
    if (saving || !ledger) return;
    setSaving(true);
    setMessage("");
    try {
      const latest = await refresh();
      if (!latest || latest.season !== b.season || latest.version < b.version)
        throw Error(
          "Unable to verify the current board. Refresh and try again.",
        );
      const received = Date.now();
      const commit = () => {
        const updated = operation(
          latest,
          read(key),
          latest.checkedAt + Math.max(0, Date.now() - received),
        );
        localStorage.setItem(key, JSON.stringify(updated));
        setLedger(updated);
      };
      if (navigator.locks) await navigator.locks.request(key, commit);
      else commit();
      setMessage(success);
    } catch (e) {
      setMessage(
        e instanceof Error && !(e instanceof DOMException)
          ? e.message
          : "Browser storage unavailable. No changes saved.",
      );
    } finally {
      setSaving(false);
    }
  }
  const disabled = !ledger || saving || busy;
  return (
    <>
      <div className="sb-hero">
        <div className="gh-kicker">
          <i />
          {b.season} · {b.week === null ? "Offseason" : "Week " + b.week} ·
          Preview
        </div>
        <h1>
          Sports<em>book</em>
        </h1>
        <div className="sb-meta">
          {current.length} PvP games <span /> {open} open <span /> Play credits
          only
        </div>
      </div>
      <div className="sb-wallet">
        <label>
          Preview as
          <select
            disabled={saving}
            value={school}
            aria-label="Preview as school"
            onChange={(e) => {
              setSchool(e.target.value);
              change(tab);
            }}
          >
            {b.schools.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <div>
          Available<b>{num(wallet.available)}</b>
        </div>
        <div>
          In play<b>{num(wallet.held)}</b>
        </div>
        <div>
          Season net
          <b className={wallet.net < 0 ? "sb-red" : "gw-good"}>
            {wallet.net > 0 ? "+" : ""}
            {num(wallet.net)}
          </b>
        </div>
      </div>
      <div className="sb-info">
        <span>Dynasty sync · {b.syncedAt ? stamp(b.syncedAt) : "Unknown"}</span>
        <button disabled={disabled && !!ledger} onClick={refresh}>
          {busy ? "Checking…" : "Refresh ↻"}
        </button>
      </div>
      {!ledger && (
        <p role="alert">Enable browser storage to save timers and tickets.</p>
      )}
      {!b.fresh && (
        <p role="alert">
          Betting paused. Dynasty needs a successful sync within the last 24
          hours.
        </p>
      )}
      {!!b.picksPause && (
        <p role="alert">
          Commissioner paused new preview picks until {stamp(b.picksPause)}.
          Existing tickets still grade.
        </p>
      )}
      <div className="sb-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            disabled={saving}
            aria-pressed={tab === t}
            onClick={() => change(t)}
          >
            {t}
            {t === "Tickets" ? " (" + tickets.length + ")" : ""}
          </button>
        ))}
      </div>
      {tab === "Lines" && (
        <div className="sb-layout">
          <div>
            {!current.length && (
              <section>
                <h2>No PvP games listed</h2>
                <p>
                  Lines cover regular-season Genesis matchups. Scores from
                  earlier weeks are below.
                </p>
              </section>
            )}
            {current.map((g) => {
              const state = status(b, g, l, clock),
                lock = cutoff(g, l);
              return (
                <section key={g.id} className="sb-card">
                  <div className="gh-row sb-head">
                    <strong className={state === "open" ? "gw-good" : ""}>
                      {state === "needs time" ? "Kickoff TBD" : state}
                    </strong>
                    <span>
                      {g.score
                        ? "Final score"
                        : lock
                          ? (l.timers[g.id] === lock
                              ? "Test lock · "
                              : "Kickoff · ") + stamp(lock)
                          : g.neutral
                            ? "Neutral site"
                            : "Away at home"}
                    </span>
                  </div>
                  {g.line ? (
                    <div className="sb-grid">
                      <small>Matchup</small>
                      <small>Spread</small>
                      <small>Moneyline</small>
                      <small>Total</small>
                      {(["away", "home"] as const).map((side) => (
                        <div className="sb-side" key={side}>
                          <div>
                            <Team name={g[side].name} />
                            <small>
                              {side === "home" ? "Home" : "Away"} ·{" "}
                              {g[side].record} · {g[side].overall} OVR
                            </small>
                          </div>
                          {markets.map((m) => {
                            const pick = offer(g.line!, m, side);
                            const existing = tickets.find(
                              (t) => t.eventId === g.id && t.market === m,
                            );
                            const active =
                              slip?.game === g.id &&
                              slip.pick.market === m &&
                              slip.pick.side === side;
                            return (
                              <button
                                key={m}
                                aria-label={
                                  labels[m] +
                                  " " +
                                  selection(pick, g.away.name, g.home.name)
                                }
                                disabled={
                                  !!existing ||
                                  disabled ||
                                  !["open", "needs time"].includes(state)
                                }
                                aria-pressed={active}
                                onClick={() => choose(g.id, pick)}
                              >
                                {priceLabel(pick)}
                                {existing?.side === side && (
                                  <small>Picked</small>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <ResultRow game={g} />
                  )}
                  {state === "needs time" && (
                    <p className="sb-timer">
                      Select a line to test a one-hour lock on this device.
                    </p>
                  )}
                  {g.line && (
                    <details>
                      <summary>How this line was set</summary>
                      <p>
                        Home edge in points · Ratings {signed(g.line.ratings)},
                        record {signed(g.line.record)}, home field{" "}
                        {signed(g.line.venue)}. Rounded to the nearest half
                        point after combining. Neutral venues get no home edge.
                      </p>
                      <p>
                        The total compares both offenses with the opposing
                        defenses. Moneyline odds follow the spread. These are
                        Genesis estimates.
                      </p>
                    </details>
                  )}
                </section>
              );
            })}
            <details className="sb-finals">
              <summary>
                Season results · {b.events.filter((g) => g.score).length} finals
              </summary>
              {b.events
                .filter((g) => g.score)
                .map((g) => (
                  <ResultRow key={g.id} game={g} />
                ))}
            </details>
          </div>
          <div className="sb-panel" ref={panel}>
            <section>
              <div className="gh-row">
                <h2>Bet slip</h2>
                {slip && (
                  <button
                    className="sb-link"
                    disabled={saving}
                    onClick={() => {
                      setSlip(null);
                      setMessage("");
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
              {message && (
                <p role="status" className="sb-message">
                  {message}
                </p>
              )}
              {slip && selected ? (
                <BetSlip
                  key={slip.game + slip.pick.market + slip.pick.side}
                  game={selected}
                  pick={slip.pick}
                  available={wallet.available}
                  state={status(b, selected, l, clock)}
                  disabled={disabled}
                  school={school}
                  timer={() =>
                    update(
                      (fresh, prev, time) =>
                        addTimer(
                          fresh,
                          prev,
                          selected.id,
                          time + 3600000,
                          time,
                        ),
                      "One-hour test lock set in this browser.",
                    )
                  }
                  save={(stake) =>
                    update(
                      (fresh, prev, time) => {
                        const next = place(
                          fresh,
                          prev,
                          selected.id,
                          school,
                          slip.pick,
                          stake,
                          time,
                        );
                        return next;
                      },
                      "Ticket saved for " +
                        school +
                        " · " +
                        num(stake) +
                        " credits.",
                    )
                  }
                  saved={tickets.some(
                    (t) =>
                      t.eventId === selected.id &&
                      t.market === slip.pick.market,
                  )}
                  history={() => change("Tickets")}
                />
              ) : (
                <p>
                  {slip
                    ? "This game has left the current week."
                    : "Choose a spread, moneyline or total to preview the payout."}
                </p>
              )}
            </section>
            <div className="sb-rules">
              <strong>Preview rules</strong>
              <p>
                Each school starts with {GENESIS_STARTING_BANKROLL} credits. One
                pick per market per game. Spreads and totals pay even money.
                Pushes and voids return the stake.
              </p>
              <p>
                Tickets stay in this browser. Results update from Dynasty finals
                when the page opens or refreshes every five minutes. No real
                money or live Discord posts.
              </p>
            </div>
          </div>
        </div>
      )}
      {tab === "Tickets" && (
        <section>
          <h2>{school} tickets</h2>
          <p>{b.season} season · Saved on this device</p>
          {!tickets.length && (
            <button className="sb-link" onClick={() => change("Lines")}>
              Browse this week’s lines →
            </button>
          )}
          {tickets.map((t) => (
            <TicketRow key={t.eventId + t.market} ticket={t} b={b} />
          ))}
        </section>
      )}
      {tab === "Standings" && (
        <section>
          <h2>Season standings</h2>
          <p>
            Simulated balances in this browser. Pending stakes count toward
            bankroll until graded.
          </p>
          <div className="sb-rank sb-caption">
            <span>School</span>
            <span>W–L–P</span>
            <span>In play</span>
            <span>Bankroll</span>
          </div>
          {b.schools
            .map((s) => account(b, l, s))
            .sort(
              (a, c) =>
                c.balance - a.balance ||
                c.wins - a.wins ||
                a.school.localeCompare(c.school),
            )
            .map((r, i) => (
              <div
                key={r.school}
                className={
                  "sb-rank" + (r.school === school ? " sb-current" : "")
                }
              >
                <strong>
                  {i + 1}. {r.school}
                </strong>
                <span>
                  {r.wins}–{r.losses}–{r.pushes}
                </span>
                <span>{num(r.held)}</span>
                <b>{num(r.balance)}</b>
              </div>
            ))}
        </section>
      )}
      {tab === "Discord" && <Discord book={b} now={clock} />}
    </>
  );
}

function ResultRow({ game: g }: { game: Event }) {
  return (
    <div className="sb-row">
      <small>Wk {g.week}</small>
      <strong>
        {g.away.name} at {g.home.name}
      </strong>
      <b>{g.score ? g.score.away + "–" + g.score.home : g.status}</b>
    </div>
  );
}
function TicketRow({ ticket: t, b }: { ticket: Ticket; b: Feed }) {
  const state = outcome(t, b);
  const score = b.events.find((e) => e.id === t.eventId)?.score;
  return (
    <div className="sb-ticket">
      <div className="gh-row">
        <strong>
          {selection(t, t.away, t.home)} · {labels[t.market]}
        </strong>
        <b
          className={
            state === "won" ? "gw-good" : state === "lost" ? "sb-red" : ""
          }
        >
          {state}
        </b>
      </div>
      <p>
        Wk {t.week} · {t.away} at {t.home}{" "}
        {score && " · " + score.away + "–" + score.home}
      </p>
      <p>
        Risked {num(t.stake)} ·{" "}
        {state === "pending"
          ? "Potential profit " + num(profit(t.stake, t.odds))
          : state === "won"
            ? "Profit +" + num(profit(t.stake, t.odds))
            : state === "lost"
              ? "Loss −" + num(t.stake)
              : "Stake returned"}{" "}
        · {stamp(t.placed)}
      </p>
    </div>
  );
}

function BetSlip({
  game: g,
  pick,
  available,
  state,
  disabled,
  school,
  timer,
  save,
  saved,
  history,
}: {
  game: Event;
  pick: Offer;
  available: number;
  state: string;
  disabled: boolean;
  school: string;
  timer: () => void;
  save: (stake: number) => void;
  saved: boolean;
  history: () => void;
}) {
  const [amount, setAmount] = useState("25");
  const [away, setAway] = useState(""),
    [home, setHome] = useState("");
  const risk = Number(amount);
  const valid = Number.isSafeInteger(risk) && risk > 0 && risk <= available;
  const gain = valid ? profit(risk, pick.odds) : 0;
  const estimate =
    away !== "" && home !== ""
      ? grade(pick, { away: Number(away), home: Number(home) })
      : null;
  const latest = g.line && offer(g.line, pick.market, pick.side);
  const changed =
    !latest || latest.odds !== pick.odds || latest.points !== pick.points;
  return (
    <div className="sb-entry">
      <div className="gh-kicker">
        {labels[pick.market]} · {signed(pick.odds)}
      </div>
      <h3>{selection(pick, g.away.name, g.home.name)}</h3>
      <p>
        {g.away.name} at {g.home.name}
      </p>
      {saved ? (
        <button className="sb-link" onClick={history}>
          View saved ticket →
        </button>
      ) : changed ? (
        <p role="alert">The line changed. Select a current price.</p>
      ) : (
        <>
          <label>
            Stake · {school}
            <input
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              max={Math.floor(available)}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <div className="sb-presets">
            {[10, 25, 50, 100].map((n) => (
              <button
                key={n}
                disabled={available < n}
                onClick={() => setAmount(String(n))}
              >
                {n}
              </button>
            ))}
          </div>
          {!valid && (
            <p role="alert">
              Enter whole credits up to {Math.floor(available)}.
            </p>
          )}
          <div className="gh-row">
            To win <b>{valid ? "+" + num(gain) : "—"}</b>
          </div>
          <div className="gh-row">
            Total return <b>{valid ? num(risk + gain) : "—"}</b>
          </div>
          {state === "needs time" ? (
            <>
              <p>
                Kickoff is unconfirmed. This test timer closes the market in one
                hour for every school on this device. A confirmed earlier
                kickoff takes priority.
              </p>
              <button disabled={disabled} className="gh-btn" onClick={timer}>
                Start 1-hour test timer
              </button>
            </>
          ) : (
            <button
              className="gh-btn"
              disabled={disabled || !valid || state !== "open"}
              onClick={() => save(risk)}
            >
              {state === "open" ? "Place preview pick" : "Market " + state}
            </button>
          )}
          <details>
            <summary>Try a final score</summary>
            <div className="gh-row">
              <label>
                {g.away.name}
                <input
                  min="0"
                  type="number"
                  inputMode="numeric"
                  value={away}
                  onChange={(e) => setAway(e.target.value)}
                />
              </label>
              <label>
                {g.home.name}
                <input
                  min="0"
                  type="number"
                  inputMode="numeric"
                  value={home}
                  onChange={(e) => setHome(e.target.value)}
                />
              </label>
            </div>
            <p>
              Simulation only ·{" "}
              {estimate && estimate !== "pending"
                ? estimate
                : "Enter a non-tied final"}
            </p>
          </details>
        </>
      )}
    </div>
  );
}
function Discord({ book: b, now }: { book: Feed; now: number }) {
  const [copied, setCopied] = useState("");
  const current = announcements({ ...b, checkedAt: now });
  const saved = b.automatic;
  const messages =
    saved &&
    saved.week === b.week &&
    saved.season === b.season &&
    saved.version === b.version &&
    JSON.stringify(saved.messages) === JSON.stringify(current.messages)
      ? saved.messages
      : current.messages;
  return (
    <section className="sb-discord">
      <div className="gh-kicker">Preview · Sending off</div>
      <h2>Discord drafts</h2>
      <p>
        {b.draftPause
          ? "Scheduled drafts paused until " +
            stamp(b.draftPause) +
            ". Current drafts shown."
          : "Weekly lines and recent finals refresh every 30 minutes."}{" "}
        Local test timers stay private.
      </p>
      <p>
        {saved
          ? "Last scheduled check · " + stamp(saved.checkedAt)
          : "Showing current drafts until the next scheduled check."}
      </p>
      {!messages.length && <p>No open lines or verified finals to announce.</p>}
      {messages.map((text) => (
        <div className="sb-draft" key={text}>
          <p>{text.replaceAll("**", "")}</p>
          <button
            className="sb-link"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                setCopied(text);
              } catch {
                setCopied("error");
              }
            }}
          >
            {copied === text ? "Copied ✓" : "Copy draft"}
          </button>
        </div>
      ))}
      {copied === "error" && (
        <p role="alert">Select the draft text to copy it.</p>
      )}
    </section>
  );
}
