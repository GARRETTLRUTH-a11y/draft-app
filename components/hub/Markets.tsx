"use client";
import { Performance } from "./Performance";
import { Matchup, Scores } from "@/components/School";
import Link from "next/link";
import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { BettingReport as Report, BonusOrder } from "@/lib/bonusBook";
import { useCommissionerFeed } from "./useCommissionerFeed";

const tabs = [
  "Parlays",
  "Futures",
  "My tickets",
  "Public picks",
  "Against the spread",
  "Model report",
] as const;
const amounts = (n: number) => (n > 0 ? "+" : "") + n;
export function Markets() {
  const {
    result: d,
    error,
    busy,
    login,
    refresh,
    replace,
  } = useCommissionerFeed<Report>("/api/genesis/markets");
  const [tab, setTab] = useState<(typeof tabs)[number]>(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("view") === "model"
      ? "Model report"
      : "Parlays",
  );
  const [saved, setSaved] = useState("");
  if (!d)
    return (
      <section className="gw-setup">
        <h1>Betting center</h1>
        {login ? (
          <Link href="/login?redirect=%2Fmarkets" className="gh-btn">
            League sign-in →
          </Link>
        ) : error ? (
          <>
            <p role="alert">{error}</p>
            <button onClick={refresh}>Retry</button>
          </>
        ) : (
          <p role="status">Checking the lines…</p>
        )}
      </section>
    );
  const personal =
    tab === "Parlays" || tab === "Futures" || tab === "My tickets";
  return (
    <>
      <div className="gx-bar">
        <Link href="/#picks">← Weekly lines</Link>
        <button onClick={refresh} disabled={busy}>
          {busy ? "Updating…" : "Refresh ↻"}
        </button>
      </div>
      <header className="gx-hero">
        <div className="gh-kicker">
          {d.year} · {d.stage} · {d.team || "Genesis"}
        </div>
        <h1>Betting center</h1>
        <p>
          {d.team
            ? d.available + " bonus credits · " + d.held + " pending"
            : "Weekly trends & bonus games"}
        </p>
      </header>
      <div className="gx-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              setTab(t);
              setSaved("");
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {saved && (
        <article role="status">
          <strong>Locked in.</strong> {saved}
        </article>
      )}
      {personal && !d.team ? (
        <section>
          <h2>Connect your picks</h2>
          <p>
            Claim a team and run <b>/link</b> in Genesis Discord to see your
            personal tickets and play with bonus credits.
          </p>
          <Link href="/#picks/link">Link instructions →</Link>
        </section>
      ) : tab === "Model report" ? (
        <Performance data={d.performance} key={d.year} />
      ) : tab === "Public picks" ? (
        <Splits d={d} />
      ) : tab === "Against the spread" ? (
        <Standings d={d} />
      ) : tab === "My tickets" ? (
        <Tickets d={d} />
      ) : (
        <>
          <Wager
            d={d}
            parlay={tab === "Parlays"}
            key={[d.year, d.week, d.team, tab].join("/")}
            onDone={(next) => {
              replace(next);
              setTab("My tickets");
              setSaved(
                "Your " +
                  (tab === "Parlays" ? "parlay" : "future") +
                  " is saved. Picks are final.",
              );
            }}
          />
          <section>
            <h2>Bonus credits</h2>
            <p>
              You start each season with 500 play credits for parlays and
              futures. A ticket costs 1–100 credits. Your regular bankroll and
              standings stay separate.
            </p>
            <h3>Upset bounty · +25</h3>
            <p>
              Back an underdog of +7.5 or more with a paid spread pick. If they
              win outright, you earn 25 bonus credits when the game settles.
            </p>
            <small>
              Includes qualifying Genesis picks from this season. No cash value.
            </small>
          </section>
        </>
      )}
    </>
  );
}

function Wager({
  d,
  parlay,
  onDone,
}: {
  d: Report;
  parlay: boolean;
  onDone: (next: Report) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [market, setMarket] = useState("conference");
  const [id, setId] = useState("");
  const [stake, setStake] = useState("10");
  const [review, setReview] = useState("");
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState("");
  const legs = d.legs.filter((l) => selected.includes(l.id));
  const choices = d.options
    .filter((f) => f.kind === market)
    .sort((a, b) => a.school.localeCompare(b.school));
  const f = choices.find((o) => o.id === id);
  const bet = Number(stake);
  const base = { stake: bet, year: d.year, week: d.week, team: d.team! };
  const order: BonusOrder = parlay
    ? { ...base, kind: "parlay", legs }
    : { ...base, kind: "future", id };
  const quote = JSON.stringify(order);
  const valid =
    Number.isSafeInteger(bet) &&
    bet >= 1 &&
    bet <= Math.min(100, d.available) &&
    (parlay
      ? legs.length >= 2 && legs.length <= 4 && legs.length === selected.length
      : !!f);
  const payout = bet * (parlay ? 2 ** legs.length : 1 + (f?.multiple || 0));
  const label = parlay
    ? legs.map((l) => l.label).join(" + ")
    : [f?.name, f?.player, f?.school].filter(Boolean).join(" · ");
  const confirming = review === quote;
  async function lock() {
    if (!valid || busy || !confirming) return;
    setBusy(true);
    setWarning("");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw Error();
      const r = await fetch("/api/genesis/markets", {
        method: "POST",
        headers: {
          authorization: "Bearer " + session.access_token,
          "content-type": "application/json",
        },
        body: quote,
      });
      const next = await r.json();
      if (!r.ok) {
        setWarning(next.error || "Check your tickets before retrying.");
        setReview("");
        return;
      }
      onDone(next);
    } catch {
      setWarning(
        "Couldn’t confirm this ticket. Refresh and check My tickets before retrying.",
      );
      setReview("");
    } finally {
      setBusy(false);
    }
  }
  if (!d.synced)
    return (
      <section>
        <h2>Waiting for Dynasty</h2>
        <p>
          New tickets open when the league and Dynasty show the same regular
          season week. You can still review the public picks and your tickets.
        </p>
      </section>
    );
  if (parlay && d.parlayPlaced)
    return (
      <section>
        <h2>Parlay locked</h2>
        <p>
          Your {d.stage} parlay is in My tickets. You can play again next week.
        </p>
      </section>
    );
  if (!parlay && !d.futuresOpen)
    return (
      <section>
        <h2>Futures closed</h2>
        <p>Futures close after Week 5. See My tickets for your selections.</p>
      </section>
    );
  return (
    <section>
      <h2>{parlay ? "Weekly parlay" : "Season futures"}</h2>
      {parlay ? (
        <>
          <p>
            Combine 2–4 spread picks you already locked on the site or in
            Discord. One ticket per week, before kickoff or a stream goes up.
          </p>
          {d.legs.length < 2 ? (
            <article>
              <strong>{d.legs.length} of 2 eligible picks</strong>
              <p>
                {d.legs.length
                  ? "You need one more open game."
                  : "Choose sides on two open PvP lines first."}{" "}
                Your own games are excluded.
              </p>
              <Link href="/#picks">See weekly lines →</Link>
            </article>
          ) : null}
          <div className="gx-tabs mk-legs">
            {d.legs.map((l) => (
              <button
                key={l.id}
                disabled={
                  busy ||
                  confirming ||
                  (!selected.includes(l.id) && selected.length >= 4)
                }
                aria-pressed={selected.includes(l.id)}
                onClick={() =>
                  setSelected(
                    selected.includes(l.id)
                      ? selected.filter((i) => i !== l.id)
                      : [...selected, l.id],
                  )
                }
              >
                <Matchup away={l.away} home={l.home} />
                <span>
                  {selected.includes(l.id) ? "✓ " : ""}
                  {l.label}
                </span>
              </button>
            ))}
          </div>
          <small>
            Each winning leg doubles the return. Pushes and voids drop out. All
            legs removed means a refund.
          </small>
        </>
      ) : (
        <>
          <p>
            Choose one outcome per category through Week 5. Your school is
            excluded. Championships and the Heisman settle from official Dynasty
            history.
          </p>
          <div className="gx-tabs">
            {(
              [
                ["conference", "Conference"],
                ["national", "National"],
                ["perfect", "Undefeated"],
                ["heisman", "Heisman"],
              ] as const
            ).map(([key, name]) => (
              <button
                key={key}
                aria-pressed={key === market}
                disabled={busy || confirming}
                onClick={() => {
                  setMarket(key);
                  setId("");
                }}
              >
                {name}
                {d.taken.includes(key) ? " ✓" : ""}
              </button>
            ))}
          </div>
          {choices.length ? (
            <>
              <select
                className="mk-select"
                disabled={busy || confirming}
                aria-label="Select future"
                value={f?.id || ""}
                onChange={(e) => setId(e.target.value)}
              >
                <option value="">
                  Select {market === "heisman" ? "a player" : "a school"}
                </option>
                {choices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {[o.player, o.school, o.conference]
                      .filter(Boolean)
                      .join(" · ")}
                  </option>
                ))}
              </select>
              <p>
                Win {choices[0].multiple} credits per credit staked, plus your
                stake.
              </p>
            </>
          ) : (
            <article>
              {d.taken.some((k) => k === market)
                ? "Locked. See My tickets for details."
                : "No eligible choices in the latest Dynasty update."}
            </article>
          )}
          <small>
            {market === "perfect"
              ? "Regular season only. One loss ends the ticket. A perfect record pays after the complete regular schedule is verified."
              : market === "heisman"
                ? "Candidates come from the current Heisman watch."
                : "Pick a Genesis school. A CPU champion also counts when settling tickets."}
          </small>
        </>
      )}
      {(parlay ? d.legs.length >= 2 : !!choices.length) && (
        <article className="mk-confirm">
          {confirming ? (
            <>
              <h3>Confirm your ticket</h3>
              <p>{label}</p>
              <b>{bet} credits at risk</b>
            </>
          ) : (
            <label>
              Bonus credits{" "}
              <input
                type="number"
                min="1"
                max={Math.min(100, d.available)}
                step="1"
                inputMode="numeric"
                value={stake}
                onChange={(e) => setStake(e.target.value)}
              />
            </label>
          )}
          {valid ? (
            <p>
              Total return if you win <strong>{payout} credits</strong> · +
              {payout - bet} profit
            </p>
          ) : (
            <p>
              Choose {parlay ? "2–4 picks" : "a selection"} and enter 1–
              {Math.min(100, d.available)} credits.
            </p>
          )}
          {confirming && <p>Your selection and stake are final once locked.</p>}
          <div className="gx-tabs">
            {confirming ? (
              <>
                <button disabled={busy} onClick={() => setReview("")}>
                  Go back
                </button>
                <button
                  className="mk-primary"
                  disabled={busy || !valid}
                  onClick={lock}
                >
                  {busy ? "Checking…" : "Lock " + bet + " credits"}
                </button>
              </>
            ) : (
              <button
                className="mk-primary"
                disabled={!valid}
                onClick={() => {
                  setWarning("");
                  setReview(quote);
                }}
              >
                Review ticket →
              </button>
            )}
          </div>
          {warning && <p role="alert">{warning}</p>}
        </article>
      )}
    </section>
  );
}

function Splits({ d }: { d: Report }) {
  const { wins, losses, pushes, even } = d.fade;
  return (
    <section>
      <h2>Fade the public</h2>
      <article>
        <b>
          {wins} wins · {losses} losses · {pushes} pushes
        </b>
        <p>
          {wins + losses
            ? Math.round((100 * wins) / (wins + losses)) +
              "% of decided games went against the majority."
            : "Waiting for settled games with a majority."}
        </p>
        <small>
          One vote per spread pick. Excludes {even} settled games with no
          majority.
        </small>
      </article>
      <h3>Public picks</h3>
      {!d.splits.length && <p>No lines have been posted this season.</p>}
      {d.splits.map((m) => {
        const total = m.a + m.h;
        const pct = total ? Math.round((100 * m.a) / total) : 0;
        return (
          <article key={m.id}>
            <small>
              {m.stage} · {m.line} · {total} picks
            </small>
            <div className="gx-bar">
              <b>
                {m.away} {total ? pct + "%" : ""} ({m.a})
              </b>
              <b>
                {m.home} {total ? 100 - pct + "%" : ""} ({m.h})
              </b>
            </div>
            {total > 0 && (
              <div className="mk-meter">
                <div style={{ width: pct + "%" }} />
              </div>
            )}
            <small>
              {m.winner === "push"
                ? "Push"
                : m.winner
                  ? m[m.winner] +
                    " covered" +
                    (m.majority
                      ? m.winner === m.majority
                        ? " · Public won"
                        : " · Fade won"
                      : "")
                  : !total
                    ? "No picks yet"
                    : !m.majority
                      ? "Even split"
                      : m[m.majority] + " leads the public vote"}
            </small>
          </article>
        );
      })}
    </section>
  );
}
function Standings({ d }: { d: Report }) {
  return (
    <section>
      <h2>Against the spread</h2>
      <p>
        Genesis PvP games graded against the posted line. Pushes are excluded
        from cover percentage.
      </p>
      {!d.standings.length && <p>No lines yet.</p>}
      {d.standings.map((s) => (
        <div className="gx-row" key={s.school}>
          <b>{s.school}</b>
          <span>
            {s.wins}–{s.losses}–{s.pushes}
            <small>W–L–P</small>
          </span>
          <strong>
            {s.pct === null ? "—" : s.pct + "%"}
            <small>{amounts(s.margin)} pts</small>
          </strong>
        </div>
      ))}
      <small>Points show total margin above or below the spread.</small>
    </section>
  );
}
function Tickets({ d }: { d: Report }) {
  const s = d.stats;
  return (
    <>
      <section>
        <h2>Bonus tickets</h2>
        {!d.graded.length && (
          <p>When you lock a parlay or future, it will appear here.</p>
        )}
        {d.graded.map((t) => (
          <article key={t.placed}>
            <small>
              {t.stage} · {t.kind} · {t.stake} credits
            </small>
            {t.label}
            <br />
            <b>
              {t.result} · {amounts(t.net)} credits
            </b>
          </article>
        ))}
        <details>
          <summary>
            Upset bounties <strong>+{d.bonus} credits</strong>
          </summary>
          {d.bounties.length ? (
            d.bounties.map((b, i) => (
              <p key={i}>
                {b.stage} · {b.label} · +25
              </p>
            ))
          ) : (
            <p>No qualifying upsets yet.</p>
          )}
        </details>
      </section>
      <section>
        <h2>My regular picks</h2>
        <article>
          <b>
            {s.won}–{s.lost} · {s.streak} streak · {amounts(s.net)} play dollars
          </b>
          <p>
            {s.roi === null
              ? "No settled picks yet"
              : s.roi + "% return on decided wagers"}
          </p>
          <small>
            Streaks follow submission order and skip pushes, voids and pending
            picks.
          </small>
        </article>
        {d.history.map((t, i) => (
          <div className="gx-row" key={i}>
            <b>
              {t.name}
              <small>
                {t.stage} ·{" "}
                {t.final ? <Scores final={t.final} /> : "Awaiting final"}
              </small>
            </b>
            <span>
              {t.price}
              <small>Stake ${t.stake}</small>
            </span>
            <strong>
              {t.result}
              <small>{amounts(t.net)}</small>
            </strong>
          </div>
        ))}
      </section>
    </>
  );
}
