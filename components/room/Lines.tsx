"use client";
import { MarketGrid, confirmation, selection } from "./Markets";
import { useState } from "react";
import { submit, when, type Data, type Props } from "./Room";
type Quote = {
  display: string;
  spread: number;
  projection: string;
  confidence: number;
  history: number;
  notes?: string[];
};
export function Lines({ d, run }: Props) {
  const teams = d.coaches
    .map((c) => c.team)
    .filter(Boolean)
    .sort();
  const [away, setA] = useState(d.proposed[0]?.away || teams[0]);
  const [home, setH] = useState(d.proposed[0]?.home || teams[1]);
  const [neutral, setN] = useState(false);
  const [featured, setF] = useState(false);
  const [quote, show] = useState<Quote | null>(null);
  const [line, setLine] = useState("");
  const [loading, load] = useState(false);
  const [error, warn] = useState("");
  const [q, search] = useState("");
  const [account, choose] = useState("");
  function review(a: string, h: string, v: Quote) {
    setA(a);
    setH(h);
    setN(false);
    show(v);
    setLine(String(v.spread));
    warn("");
  }
  async function generate() {
    load(true);
    warn("");
    try {
      const r: Quote = await submit(d, {
        action: "quote",
        away,
        home,
        neutral,
      });
      show(r);
      setLine(String(r.spread));
    } catch (e) {
      warn((e as Error).message);
    } finally {
      load(false);
    }
  }
  const chosen = d.ledger.find((r) => r.key === account);
  return (
    <>
      <div className="op-split">
        <div>
          <section>
            <div className="op-row">
              <h2>Genesis Lines</h2>
              <a href="/sportsbook">Sportsbook →</a>
            </div>
            <p>
              Coach PvP results carry the most weight. Genesis compares opponent
              strength, shared opponents and head-to-head games before factoring
              in team ratings and home field. Review the spread before posting.
            </p>
            {d.proposed.map((g) => (
              <div className="op-list op-row" key={g.away}>
                <b>
                  {g.away} at {g.home}
                  <small>
                    {g.display} · projected {g.projection}
                  </small>
                </b>
                <button
                  disabled={loading}
                  onClick={() =>
                    review(g.away, g.home, { ...g, spread: g.line })
                  }
                >
                  Review
                </button>
              </div>
            ))}
            {d.proposed.length > 0 && (
              <button
                onClick={() =>
                  run(
                    { action: "openAll" },
                    "Confirm all " +
                      d.proposed.length +
                      " listed spreads and create preview threads?",
                  )
                }
              >
                Confirm all suggested lines
              </button>
            )}
            <div className="op-inset">
              <h3>Generate &amp; review</h3>
              <div className="op-fields">
                {["Away", "Home"].map((k, i) => (
                  <label key={k}>
                    {k}
                    <select
                      disabled={loading}
                      value={i ? home : away}
                      onChange={(e) => {
                        (i ? setH : setA)(e.target.value);
                        show(null);
                      }}
                    >
                      {teams.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <div className="op-row">
                <label>
                  <input
                    type="checkbox"
                    disabled={loading}
                    checked={neutral}
                    onChange={(e) => {
                      setN(e.target.checked);
                      show(null);
                    }}
                  />{" "}
                  Neutral site
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={featured}
                    onChange={(e) => setF(e.target.checked)}
                  />{" "}
                  Game of the week
                </label>
              </div>
              <button disabled={away === home || loading} onClick={generate}>
                {loading ? "Calculating…" : "Generate line"}
              </button>
              {error && <p role="alert">{error}</p>}
              {quote && (
                <>
                  <h3>
                    {quote.display} · {quote.projection}
                  </h3>
                  <p>
                    {quote.confidence}/100 data coverage · {quote.history} PvP
                    games
                  </p>
                  {quote.notes && (
                    <details>
                      <summary>Why this spread?</summary>
                      {quote.notes.map((note) => (
                        <p key={note}>{note}</p>
                      ))}
                    </details>
                  )}
                  <label>
                    Away spread · negative favors {away}
                    <input
                      type="number"
                      step="0.5"
                      value={line}
                      onChange={(e) => setLine(e.target.value)}
                    />
                  </label>
                  <button
                    className="op-primary"
                    disabled={line === "" || loading}
                    onClick={() =>
                      run(
                        {
                          action: "open",
                          away,
                          home,
                          neutral,
                          featured,
                          line: Number(line),
                        },
                        "Open " +
                          away +
                          " at " +
                          home +
                          " with " +
                          away +
                          " " +
                          (Number(line) > 0 ? "+" : "") +
                          line +
                          " in preview?",
                      )
                    }
                  >
                    Confirm line &amp; thread
                  </button>
                </>
              )}
            </div>
          </section>
          <section>
            <h2>Room tickets</h2>
            <p>
              All three markets share one play-money balance. Set kickoff below
              to open coach picks.
            </p>
            <label>
              Preview account
              <select value={account} onChange={(e) => choose(e.target.value)}>
                <option value="">Select account</option>
                {d.ledger.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name} · {r.available} available
                  </option>
                ))}
                {d.coaches.map((c) => (
                  <option key={c.id} value={"coach:" + c.id}>
                    Test · {c.name}
                  </option>
                ))}
              </select>
            </label>
            {chosen && (
              <p>
                {chosen.balance} credits · {chosen.pending} reserved ·{" "}
                {chosen.available} available
              </p>
            )}
            {d.paused && <p>Picks paused in Commissioner Control.</p>}
            {!d.lines.length && (
              <p>Confirm a line to open the first ticket for this week.</p>
            )}
            {d.lines.map((m) => (
              <Ticket key={m.key} d={d} run={run} m={m} account={account} />
            ))}
          </section>
        </div>
        <aside>
          <section>
            <h2>Bankrolls</h2>
            <p>Available credits after pending wagers</p>
            {d.ledger.map((r, i) => (
              <div className="op-list op-row" key={r.key}>
                <b>
                  {i + 1}. {r.name}
                  <small>
                    {r.settled} graded · {r.bonus} win bonus
                  </small>
                </b>
                <strong>{r.available.toLocaleString()}</strong>
              </div>
            ))}
          </section>
        </aside>
      </div>
      <section>
        <details>
          <summary>Matchup history · {d.total} total</summary>
          <input
            type="search"
            aria-label="Search betting history"
            value={q}
            onChange={(e) => search(e.target.value)}
            placeholder="Search team, week or year"
          />
          {d.archive
            .filter((r) =>
              [r.season, r.stage, r.away, r.home]
                .join(" ")
                .toLowerCase()
                .includes(q.toLowerCase()),
            )
            .map((r, i) => (
              <div className="op-list op-row" key={i}>
                <b>
                  {r.season} · {r.stage}
                  <small>
                    {r.away} at {r.home}
                  </small>
                </b>
                <span>
                  {r.display}
                  <small>{r.result}</small>
                </span>
              </div>
            ))}
        </details>
      </section>
    </>
  );
}
function Ticket({
  d,
  run,
  m,
  account,
}: Props & { m: Data["lines"][number]; account: string }) {
  const game = m.key;
  const [stake, set] = useState("10");
  const [time, kick] = useState("");
  const [a, setA] = useState("");
  const [h, setH] = useState("");
  const [reason, choose] = useState("auto_sim");
  return (
    <div className="op-inset">
      <div className="op-row">
        <small>
          {m.stage} · {m.preview ? "Preview copy" : "Original room"}
        </small>
        <strong>{m.status}</strong>
      </div>
      <h3>
        {m.featured ? "★ " : ""}
        {m.away} at {m.home}
      </h3>
      <b>{m.display}</b>
      {m.opening && m.opening !== m.display && <p>Model · {m.opening}</p>}
      {m.kickoff && <p>Kickoff · {when(m.kickoff)}</p>}
      {m.final && (
        <p>
          Final · {m.final} · ATS {m.winner}
          {m.autoGraded ? " · EA graded" : ""}
        </p>
      )}
      {m.status === "open" && (
        <>
          <label>
            Stake
            <input
              type="number"
              min="1"
              step="1"
              value={stake}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          {m.marketLine && m.kickoff ? (
            <MarketGrid
              line={m}
              amount={Number(stake)}
              locked={
                d.paused ||
                !account ||
                !Number.isSafeInteger(Number(stake)) ||
                Number(stake) < 1
              }
              mine={m.votes
                .filter((v) => v.account === account)
                .map((v) => v.price)}
              choose={(t) =>
                run(
                  {
                    action: "pick",
                    game,
                    market: t.market,
                    stake: Number(stake),
                    side: t.side,
                    ...(account.startsWith("coach:")
                      ? { player: Number(account.slice(6)) }
                      : { account }),
                  },
                  confirmation(t, m, Number(stake)),
                )
              }
            />
          ) : (
            <>
              <p>
                {m.marketLine
                  ? "Set kickoff to open all three markets."
                  : "A verified Dynasty matchup is required for account picks."}
              </p>
              {account.startsWith("coach:") && (
                <>
                  <small>Test account · Manual spread simulation</small>
                  <div className="op-row">
                    {(["away", "home"] as const).map((side) => (
                      <button
                        key={side}
                        className="op-primary"
                        disabled={d.paused || !account || !Number(stake)}
                        onClick={() =>
                          run(
                            {
                              action: "pick",
                              game,
                              stake: Number(stake),
                              side,
                              ...(account.startsWith("coach:")
                                ? { player: Number(account.slice(6)) }
                                : { account }),
                            },
                            "Lock " +
                              stake +
                              " preview credits on " +
                              m[side] +
                              " against the spread?",
                          )
                        }
                      >
                        {m[side]}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
      <details>
        <summary>Votes · {m.votes.length}</summary>
        {m.votes.map((v, i) => (
          <p key={i}>
            {v.name} · {selection(v.price, m)} · {v.wager ?? "No stake"}
          </p>
        ))}
      </details>
      {["open", "locked"].includes(m.status) && (
        <details>
          <summary>Kickoff, lock &amp; result</summary>
          {m.status === "open" && (
            <>
              <label>
                Kickoff · local time
                <input
                  type="datetime-local"
                  value={time}
                  onChange={(e) => kick(e.target.value)}
                />
              </label>
              <div className="op-row">
                <button
                  disabled={!time}
                  onClick={() =>
                    run({
                      action: "kickoff",
                      game,
                      value: new Date(time).toISOString(),
                    })
                  }
                >
                  Set kickoff
                </button>
                <button
                  onClick={() =>
                    run({ action: "lock", game }, "Close this preview line?")
                  }
                >
                  Lock now
                </button>
              </div>
            </>
          )}
          {m.score ? (
            <p>
              EA final · {m.score.away}–{m.score.home}
            </p>
          ) : (
            <div className="op-fields">
              <label>
                {m.away}
                <input
                  type="number"
                  value={a}
                  onChange={(e) => setA(e.target.value)}
                />
              </label>
              <label>
                {m.home}
                <input
                  type="number"
                  value={h}
                  onChange={(e) => setH(e.target.value)}
                />
              </label>
            </div>
          )}
          <button
            disabled={!m.score && (!a || !h)}
            onClick={() =>
              run(
                { action: "final", game, scoreA: Number(a), scoreH: Number(h) },
                "Grade " +
                  (m.score?.away ?? a) +
                  "–" +
                  (m.score?.home ?? h) +
                  " and update the preview ledger?",
              )
            }
          >
            Grade final
          </button>
          <select
            aria-label="Void reason"
            value={reason}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="auto_sim">Auto sim</option>
            <option value="force_win">Force win</option>
          </select>
          <button
            onClick={() =>
              run(
                { action: "void", game, value: reason },
                "Void this line and release all preview stakes?",
              )
            }
          >
            Void &amp; refund
          </button>
        </details>
      )}
    </div>
  );
}
