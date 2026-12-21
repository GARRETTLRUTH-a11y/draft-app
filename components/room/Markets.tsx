"use client";
import { Scores, Matchup } from "@/components/School";
import { useState, useEffect } from "react";
import { Team } from "@/components/hub/Sections";
import {
  markets,
  labels,
  offer,
  priceLabel,
  profit,
  type Offer,
  type prices,
} from "@/lib/sportsbook";
import type { CoachView, Change } from "@/lib/coachPortal";
import "./markets.css";
export const cash = (value: number) =>
  value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  });
export const selection = (t: Offer, m: { away: string; home: string }) =>
  (t.market === "total" ? "" : m[t.side] + " ") + priceLabel(t);
export const confirmation = (
  t: Offer,
  m: { away: string; home: string },
  amount: number,
) =>
  "Lock " +
  cash(amount) +
  " on " +
  selection(t, m) +
  " for " +
  m.away +
  " at " +
  m.home +
  "? A win returns " +
  cash(amount + profit(amount, t.odds)) +
  " including your stake. This play-money pick is final.";
type Line = {
  away: string;
  home: string;
  marketLine: ReturnType<typeof prices> | null;
  kickoff?: string;
  status: string;
};
const stamp = (s: string) =>
  new Date(s).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " ET";
export function MarketGrid({
  line,
  locked,
  mine,
  choose,
  amount,
}: {
  line: Line;
  locked: boolean;
  mine: Offer[];
  choose: (t: Offer) => void;
  amount: number;
}) {
  const price = line.marketLine;
  const [clock, update] = useState(() => Date.now());
  useEffect(() => {
    if (!line.kickoff) return;
    const timer = setInterval(() => update(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [line.kickoff]);
  const closed =
    !line.kickoff ||
    !(Date.parse(line.kickoff) > clock) ||
    line.status !== "open";
  if (!price) return <p>Markets closed until the matchup is verified.</p>;
  return (
    <>
      <div className="mg-grid">
        {markets.map((m) => (
          <div key={m} className="mg-col">
            <small>{labels[m]}</small>
            {(["away", "home"] as const).map((side) => {
              const t = offer(price, m, side);
              const found = mine.find((p) => p.market === m);
              const owned = found?.side === side;
              const shown = owned ? found : t;
              return (
                <button
                  key={side}
                  type="button"
                  aria-label={labels[m] + " " + selection(shown, line)}
                  aria-pressed={owned}
                  disabled={locked || closed || !!found}
                  onClick={() => choose(t)}
                >
                  <span>
                    {m === "total"
                      ? side === "away"
                        ? "Over"
                        : "Under"
                      : line[side]}
                  </span>
                  <b>{m === "total" ? shown.points : priceLabel(shown)}</b>
                  {owned ? (
                    <small>Selected ✓</small>
                  ) : (
                    !closed &&
                    !locked &&
                    !found && <small>Win {cash(profit(amount, t.odds))}</small>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {closed && (
        <p className="op-warn">
          {!line.kickoff
            ? "Opens when the commissioner sets kickoff."
            : "Picks closed"}
        </p>
      )}
    </>
  );
}
export function Picks({
  v,
  ask,
  inspecting,
  full = false,
}: {
  v: CoachView;
  ask: (c: Change, p: string) => void;
  inspecting: boolean;
  full?: boolean;
}) {
  const { book } = v;
  const [stake, bet] = useState("25"),
    [tab, go] = useState("Lines"),
    [filter, show] = useState("All");
  const amount = Number(stake);
  const valid =
    book.available !== null &&
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    amount <= book.available;
  const open = book.lines.filter((m) => m.status === "open");
  const pending = book.history.filter((p) => p.result === "pending").length;
  const history = book.history.filter(
    (t) => filter === "All" || (filter === "Open") === (t.result === "pending"),
  );
  return (
    <section className={"mg" + (full ? " mg-full" : "")}>
      <div className="op-row">
        <h2>Genesis picks</h2>
        {full ? (
          <span className="gh-kicker">Play money</span>
        ) : (
          <a href="/sportsbook">Full sportsbook →</a>
        )}
      </div>
      {book.balance !== null ? (
        <div className="mg-wallet">
          <div>
            <b>{cash(book.available!)}</b>Available
          </div>
          <div>
            <b>{cash(book.pending)}</b>In play
          </div>
          <div>
            <b>{cash(book.balance)}</b>Balance
          </div>
        </div>
      ) : (
        <p>
          {inspecting
            ? "Balances and tickets are private."
            : "Use a verified Discord account to access your play-money balance."}
        </p>
      )}
      <div className="mg-nav">
        {["Lines", "Tickets", "Standings"].map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => go(t)}>
            {t}
            {t === "Tickets" && pending ? " (" + pending + ")" : ""}
          </button>
        ))}
      </div>
      {tab === "Lines" ? (
        <>
          {v.paused && (
            <p className="op-warn">
              New picks are paused. Existing tickets still settle.
            </p>
          )}
          {open.length > 0 && book.available !== null && !v.paused && (
            <div className="mg-stake">
              <label>
                Stake per pick
                <input
                  type="number"
                  min={1}
                  step={1}
                  max={book.available}
                  value={stake}
                  onChange={(e) => bet(e.target.value)}
                  inputMode="numeric"
                />
              </label>
              {[10, 25, 50, 100].map((n) => (
                <button
                  key={n}
                  disabled={n > book.available!}
                  aria-pressed={n === amount}
                  onClick={() => bet(String(n))}
                >
                  {cash(n)}
                </button>
              ))}
              {!valid && (
                <p role="alert">
                  Choose whole credits within your available balance.
                </p>
              )}
            </div>
          )}
          {!book.lines.length && !v.proposed.length && (
            <p>No PvP lines for this week.</p>
          )}
          <div className="mg-games">
            {book.lines.map((m) => (
              <article key={m.key}>
                <div className="op-row">
                  <small>{m.kickoff ? stamp(m.kickoff) : v.label}</small>
                  <span
                    className={m.status === "open" && m.kickoff ? "op-ok" : ""}
                  >
                    {m.status === "open" && !m.kickoff
                      ? "Kickoff TBD"
                      : m.status}
                  </span>
                </div>
                <div className="mg-game">
                  <Team name={m.away} player /> <small>AT</small>{" "}
                  <Team name={m.home} player />
                </div>
                {m.status === "open" ? (
                  <MarketGrid
                    line={m}
                    locked={!valid || v.paused}
                    amount={amount}
                    mine={m.mine.map((t) => t.price)}
                    choose={(t) =>
                      ask(
                        {
                          action: "pick",
                          market: t.market,
                          game: m.key,
                          side: t.side,
                          stake: amount,
                        },
                        confirmation(t, m, amount),
                      )
                    }
                  />
                ) : (
                  <p>
                    {m.display}{" "}
                    {m.final && (
                      <>
                        {" "}
                        · Final <Scores final={m.final} />
                      </>
                    )}
                    {m.autoGraded && " · EA graded"}
                  </p>
                )}
                {m.mine.map((t) => (
                  <p className="op-ok" key={t.price.market}>
                    {labels[t.price.market]} · {selection(t.price, m)} ·{" "}
                    {cash(t.stake ?? 0)}
                  </p>
                ))}
              </article>
            ))}
            {v.proposed.map((m, i) => (
              <article key={i}>
                <small>Awaiting commissioner confirmation</small>
                <div className="mg-game">
                  <Team name={m.away} player />
                  <small>AT</small>
                  <Team name={m.home} player />
                </div>
                <span>Projected spread · {m.display}</span>
              </article>
            ))}
          </div>
          <details>
            <summary>How picks work</summary>
            <p>
              One ticket per market per game. All three markets share one
              play-money balance. Spreads and totals pay even money. Moneyline
              payouts use the odds you confirm.
            </p>
            <p>
              Kickoff closes picks. Verified Dynasty finals grade automatically.
              Pushes and voids return your stake. Unverified results stay
              pending.
            </p>
          </details>
        </>
      ) : tab === "Tickets" ? (
        <>
          {book.balance !== null && (
            <>
              <p>
                Starting balance {cash(book.balance - book.net - book.bonus)} ·
                Net picks {cash(book.net)} · Win bonuses {cash(book.bonus)}
              </p>
              <details className="mg-log">
                <summary>Bankroll history</summary>
                <p>
                  Balance after each payout and win bonus. Open stakes reduce
                  available credits until grading.
                </p>
                {book.activity.map((e, i) => (
                  <div className="op-list op-row" key={i}>
                    <span>
                      {e.label}
                      <small>{stamp(e.at)}</small>
                    </span>
                    <div className="op-right">
                      <b className={e.delta > 0 ? "op-ok" : "op-warn"}>
                        {e.delta > 0 ? "+" : ""}
                        {cash(e.delta)}
                      </b>
                      <small>{cash(e.balance)} balance</small>
                    </div>
                  </div>
                ))}
                {!book.activity.length && <p>No payouts or bonuses yet.</p>}
              </details>
              <div className="op-chips">
                {["All", "Open", "Graded"].map((t) => (
                  <button
                    key={t}
                    aria-pressed={filter === t}
                    onClick={() => show(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {!history.length && <p>No tickets in this group.</p>}
              {history.map((t, i) => (
                <div key={i} className="op-list">
                  <small>
                    {t.year} · {t.stage ?? "Week " + ((t.week ?? 1) - 1)} ·{" "}
                    {stamp(t.placed)}
                  </small>
                  <div className="op-row">
                    <b>
                      <Matchup away={t.away} home={t.home} />
                    </b>
                    <span>
                      {t.final && (
                        <>
                          Final <Scores final={t.final} />
                        </>
                      )}
                    </span>
                  </div>
                  <p>
                    {labels[t.price.market]} · {selection(t.price, t)} · Stake{" "}
                    {cash(t.stake)}
                  </p>
                  <div className="op-row">
                    <strong>{t.result.toUpperCase()}</strong>
                    <b
                      className={
                        t.net > 0 ? "op-ok" : t.net < 0 ? "op-warn" : ""
                      }
                    >
                      {t.result === "pending"
                        ? "To win " + cash(profit(t.stake, t.price.odds))
                        : t.net === 0
                          ? "Stake returned"
                          : (t.net > 0 ? "+" : "") + cash(t.net)}
                    </b>
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      ) : (
        <>
          <p>Ranked by total play-money balance, including win bonuses.</p>
          {v.standings.map((r, i) => (
            <div className="op-row op-list" key={i}>
              <b>
                {i + 1}. {r.name}
                <small>{r.settled} graded</small>
              </b>
              <strong>{cash(r.balance)}</strong>
            </div>
          ))}
          {!v.standings.length && <p>Standings appear after the first pick.</p>}
        </>
      )}
    </section>
  );
}
