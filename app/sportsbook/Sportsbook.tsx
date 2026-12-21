"use client";
import { Scores, Matchup } from "@/components/School";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { Team } from "@/components/hub/Sections";
import { announcements, signed, type Event, type Feed } from "@/lib/sportsbook";
import { cash } from "@/components/room/Markets";
import "./sportsbook.css";

type AdminFeed = Feed & {
  standings: {
    name: string;
    balance: number;
    pending: number;
    settled: number;
  }[];
};
const stamp = (n: number | string) =>
  new Date(n).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " ET";
export function Sportsbook({ ownerPlaying }: { ownerPlaying: boolean }) {
  const {
    result: b,
    error,
    busy,
    refresh,
  } = useCommissionerFeed<AdminFeed>("/api/genesis/sportsbook");
  const [clock, tick] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [tab, go] = useState("Matchups");
  if (!b)
    return (
      <section>
        <p>{error || "Checking Dynasty prices…"}</p>
        <button disabled={busy} onClick={refresh}>
          Retry
        </button>
      </section>
    );
  const current = b.events.filter((g) => g.week === b.week);
  return (
    <div className="sb">
      <section>
        <div className="op-row">
          <h2>Commissioner board</h2>
          <Link href="/#lines">Manage lines →</Link>
        </div>
        <p>
          {b.season} · {b.week === null ? "Week unavailable" : "Week " + b.week}{" "}
          · {b.fresh ? "EA synced " + stamp(b.syncedAt!) : "Sync needed"}
        </p>
        {!ownerPlaying && (
          <p>
            <Link href="/coach">Assign your coach account</Link> to make picks
            with your own balance.
          </p>
        )}
        <p>
          Confirm each spread and set kickoff under Manage lines. Coaches can
          then pick all three markets. Play money only.
        </p>
        <div className="op-chips">
          {["Matchups", "Standings", "Finals", "Discord"].map((t) => (
            <button key={t} aria-pressed={t === tab} onClick={() => go(t)}>
              {t}
            </button>
          ))}
          <button disabled={busy} onClick={refresh}>
            Refresh ↻
          </button>
        </div>
        {tab === "Matchups" ? (
          <>
            {!current.length && <p>No PvP games scheduled this week.</p>}
            <div className="mg-games">
              {current.map((g) => (
                <article key={g.id} className="op-inset">
                  <div className="op-row">
                    <small>
                      {g.status === "scheduled"
                        ? g.kickoff
                          ? g.kickoff <= clock
                            ? "Locked"
                            : stamp(g.kickoff)
                          : "Kickoff TBD"
                        : g.status}
                    </small>
                    <b>
                      {g.score ? (
                        <Scores final={g.score.away + "–" + g.score.home} />
                      ) : g.line ? (
                        "O/U " + g.line.total
                      ) : (
                        ""
                      )}
                    </b>
                  </div>
                  {(["away", "home"] as const).map((side) => (
                    <div className="op-row op-list" key={side}>
                      <div>
                        <Team name={g[side].name} player />
                        <small>
                          {g[side].record} · {g[side].overall} OVR
                        </small>
                      </div>
                      {g.line && (
                        <strong>
                          {signed(
                            side === "away" ? g.line.spread : -g.line.spread,
                          )}{" "}
                          · ML{" "}
                          {signed(
                            side === "away" ? g.line.awayML : g.line.homeML,
                          )}
                        </strong>
                      )}
                    </div>
                  ))}
                  {g.line && (
                    <details>
                      <summary>How this line was set</summary>
                      <p>
                        The commissioner confirms each spread. New projections
                        weigh coach PvP results by opponent strength, shared
                        opponents and head-to-head games. Team ratings can add
                        up to 4.5 points. Home field adds one point unless the
                        site is neutral. CPU wins add nothing and losses cost at
                        most 1.5 points per coach. Moneylines follow the spread.
                        The total compares both offenses with the opposing
                        defenses.
                      </p>
                    </details>
                  )}
                </article>
              ))}
            </div>
          </>
        ) : tab === "Standings" ? (
          b.standings.map((r, i) => (
            <div key={i} className="op-row op-list">
              <b>
                {i + 1}. {r.name}
                <small>
                  {r.settled} graded · {cash(r.pending)} in play
                </small>
              </b>
              <strong>{cash(r.balance)}</strong>
            </div>
          ))
        ) : tab === "Finals" ? (
          b.events
            .filter((g) => g.score)
            .map((g) => <ResultRow key={g.id} game={g} />)
        ) : (
          <Discord book={b} now={clock} />
        )}
      </section>
    </div>
  );
}
function ResultRow({ game: g }: { game: Event }) {
  return (
    <div className="sb-row">
      <small>Wk {g.week}</small>
      <strong>
        <Matchup away={g.away.name} home={g.home.name} />
      </strong>
      <b>
        {g.score ? (
          <Scores final={g.score.away + "–" + g.score.home} />
        ) : (
          g.status
        )}
      </b>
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
    <div className="sb-discord">
      <div className="gh-kicker">Preview · Sending off</div>
      <h2>Discord drafts</h2>
      <p>
        {b.draftPause
          ? "Scheduled drafts paused until " +
            stamp(b.draftPause) +
            ". Current drafts shown."
          : "Weekly lines and recent finals refresh every 30 minutes."}{" "}
        No messages are sent.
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
    </div>
  );
}
