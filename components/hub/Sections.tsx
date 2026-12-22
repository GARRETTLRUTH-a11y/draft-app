"use client";
import { cpuMatch } from "@/lib/autopilot";
import { SchoolName, Score } from "@/components/School";
import { WagerEditor } from "./WagerEditor";
import { useEffect, useState } from "react";
import Link from "next/link";
import { discordThread, gameStatus, thisWeek } from "@/lib/playerWeek";
import { currentDynastyWeek, teamKey } from "@/lib/dynasty";
import type { MemberWeek } from "@/lib/memberWeek";
import { teamConferenceWithOverrides } from "@/lib/cfbTeams";
import {
  formatWeekLabel,
  type SeasonData,
  type GenesisPickMatchup,
  type GenesisPickSide,
  type GenesisPick,
} from "@/lib/season";
import {
  genesisBankrollRows,
  genesisAvailableBankroll,
  GENESIS_STARTING_BANKROLL,
  saveGenesisPick,
} from "@/lib/pickLedger";

export type Live = {
  saved?: (id: string, pick: GenesisPick, synced: boolean) => void;
  seasonId: string;
  owner: boolean;
  viewer?: string;
  team?: string;
  guild?: string;
  genesis?: boolean;
};
export function Team({
  name,
  player,
  auto,
}: {
  name: string;
  player?: boolean;
  auto?: boolean;
}) {
  return <SchoolName name={name} auto={auto} player={player} board />;
}
export function Draft({
  room,
  live,
  started,
  setStarted,
  picked,
  setPicked,
}: {
  room: SeasonData;
  live?: Live;
  started: boolean;
  setStarted: (v: boolean) => void;
  picked: string[];
  setPicked: (v: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const teams = [
    ...new Set(room.players.map((p) => p.team).filter((t): t is string => !!t)),
  ];
  const left = teams.filter((t) => !picked.includes(t));
  const rows = room.players.map((p, i) => ({
    ...p,
    number: i + 1,
    team: started ? picked[i] : p.team,
  }));
  const filtered = rows.filter((p) =>
    [
      p.name,
      p.team,
      teamConferenceWithOverrides(p.team, room.teamConferenceOverrides),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div className="gh-row gh-actions">
        <input
          className="gh-input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find team, coach or conference"
          aria-label="Filter team assignments"
        />
        {live ? (
          <div className="gh-buttons">
            {room.sourceDraftId && (
              <Link
                className="gh-btn"
                href={"/room/" + encodeURIComponent(room.sourceDraftId)}
              >
                Open linked draft
              </Link>
            )}
            <Link className="gh-ghost" href="/rooms">
              Saved drafts
            </Link>
            {live.owner && (
              <Link className="gh-ghost" href="/create">
                New draft
              </Link>
            )}
          </div>
        ) : started ? (
          <button
            className="gh-ghost"
            onClick={() => {
              setStarted(false);
              setPicked([]);
              setQuery("");
            }}
          >
            Exit mock draft
          </button>
        ) : (
          <button
            className="gh-btn"
            onClick={() => {
              setStarted(true);
              setQuery("");
            }}
          >
            Start mock draft
          </button>
        )}
      </div>
      {started && (
        <section className="gh-panel gh-mock">
          <div className="gh-row">
            <h2 aria-live="polite">
              {left.length
                ? "On the clock · " + room.players[picked.length].name
                : "Mock draft complete"}
            </h2>
            <button
              disabled={!picked.length}
              className="gh-ghost"
              onClick={() => setPicked(picked.slice(0, -1))}
            >
              Undo last pick
            </button>
          </div>
          <p>Mock picks stay separate from the current season’s teams.</p>
          <div className="gh-buttons">
            {left.map((t) => (
              <button
                key={t}
                className="gh-ghost"
                onClick={() => {
                  setPicked([...picked, t]);
                  setQuery("");
                }}
              >
                <Team name={t} />
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="gh-board">
        <div className="gh-draft-row gh-head">
          <span>{live ? "#" : "Pick"}</span>
          <span>Coach</span>
          <span>Team</span>
          <span>Conference</span>
        </div>
        {filtered.map((p) => (
          <div className="gh-draft-row" key={p.id}>
            <span>{String(p.number).padStart(2, "0")}</span>
            <span>{p.name}</span>
            {p.team ? (
              <Team name={p.team} />
            ) : (
              <span className="gh-subtle">
                {started && p.number === picked.length + 1
                  ? "On the clock"
                  : "Unassigned"}
              </span>
            )}
            <span>
              {teamConferenceWithOverrides(
                p.team,
                room.teamConferenceOverrides,
              ) || "—"}
            </span>
          </div>
        ))}
        {!filtered.length && (
          <p className="gh-empty">No matching teams or coaches.</p>
        )}
      </div>
    </>
  );
}

function spread(points: number) {
  return points === 0 ? "PK" : (points > 0 ? "+" : "−") + Math.abs(points);
}
function Line({
  match: m,
  ended,
  live,
  viewer,
  available,
  save,
}: {
  match: GenesisPickMatchup;
  ended: boolean;
  live?: Live;
  viewer?: string;
  available: number;
  save: (side: GenesisPickSide, amount: number) => string;
}) {
  const [side, setSide] = useState<GenesisPickSide | null>(null);
  const [amount, setAmount] = useState("25");
  const [error, setError] = useState("");
  const pick = viewer ? m.picks[viewer] : undefined;
  const status = gameStatus(m, live?.team, viewer);
  const url = live?.genesis
    ? discordThread(live.guild, m.threadId, m.starterMessageId)
    : null;
  const canPlay =
    live?.genesis &&
    live.team &&
    live.saved &&
    viewer &&
    !ended &&
    status === "open" &&
    !pick;
  const active = !live && !pick && m.status === "open";
  const sides = ["away", "home"] as const;
  return (
    <article className="gh-panel gh-market">
      {m.ruling&&<p className="gh-label">{m.ruling.kind==="reported"?"Disconnect · Grading paused":m.ruling.kind==="replay"?"Replay pending · Picks stay locked":m.ruling.kind==="accept"?"* Disconnect · Commissioner-approved final":"Commissioner ruling"} · <a href="/history#season-summary">League history</a></p>}
      <div className="gh-row">
        <span className="gh-label">
          {m.stage || formatWeekLabel(m.seasonWeek ?? 0)} · {m.seasonYear}
        </span>
        <span
          className={
            "gh-label " + (status === "open" && !ended ? "gh-green" : "")
          }
        >
          {m.status === "settled"
            ? "Final"
            : ended
              ? "Final · grading"
              : status === "own"
                ? "Your game"
                : status === "locked"
                  ? "Locked"
                  : pick && m.status === "open"
                    ? "Pick locked"
                    : m.status}
        </span>
      </div>
      {sides.map((t) => {
        const team = t === "away" ? m.awayTeam : m.homeTeam;
        const value = spread(t === "away" ? m.awayLine : -m.awayLine);
        return (
          <div key={t} className="gh-row gh-side">
            <Team name={team} player />
            {m.status === "settled" && (
              <strong>
                <Score
                  player
                  value={
                    (t === "away" ? m.finalAwayScore : m.finalHomeScore) ?? "—"
                  }
                />
              </strong>
            )}
            {active ? (
              <button
                aria-label={team + " " + value}
                aria-pressed={side === t}
                onClick={() => {
                  setSide(t);
                  setError("");
                }}
                className="gh-odd"
              >
                {value}
              </button>
            ) : (
              <span className={"gh-odd " + (pick?.side === t ? "gh-held" : "")}>
                {value}
              </span>
            )}
          </div>
        );
      })}
      {m.status === "settled" && (
        <p>
          {m.atsWinner === "push"
            ? "Push"
            : m.atsWinner
              ? (m.atsWinner === "away" ? m.awayTeam : m.homeTeam) + " covered"
              : "Final score recorded"}
        </p>
      )}
      {pick && (
        <p className="gh-slip">
          Your pick · {pick.side === "away" ? m.awayTeam : m.homeTeam}{" "}
          {spread(
            pick.lockedPrice?.points ??
              (pick.side === "away" ? m.awayLine : -m.awayLine),
          )}{" "}
          {pick.wager ? " · $" + pick.wager : ""}{" "}
          {m.status === "settled" && m.atsWinner && m.atsWinner !== "push"
            ? m.atsWinner === pick.side
              ? " · Won"
              : " · Lost"
            : ""}
        </p>
      )}
      {live?.genesis &&
        m.scheduledKickoffAt &&
        !ended &&
        m.status === "open" && (
          <p>
            Kickoff ·{" "}
            {new Date(m.scheduledKickoffAt).toLocaleString(undefined, {
              weekday: "short",
              hour: "numeric",
              minute: "2-digit",
              timeZoneName: "short",
            })}
          </p>
        )}
      {live?.genesis && status === "own" && !ended && (
        <p>You can’t pick your own game.</p>
      )}
      {pick && live?.genesis && m.pickSyncPending && (
        <p role="status">Pick locked · Discord update pending</p>
      )}
      {canPlay && viewer && (
        <WagerEditor
          match={m}
          viewer={viewer}
          live={live}
          available={available}
        />
      )}
      {url && m.status !== "voided" ? (
        <a
          className={
            status === "open" && !ended && !canPlay
              ? "pl-go pl-thread"
              : "pl-thread"
          }
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {status === "open" && !ended && !canPlay
            ? "Make pick in Discord"
            : "View Discord thread"}{" "}
          <svg
            width="18"
            height="18"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <path d="M4 16 16 4M5 4h11v11" />
          </svg>
        </a>
      ) : (
        live &&
        !canPlay &&
        status === "open" &&
        !ended && (
          <p>
            Pick in the {m.awayTeam} vs {m.homeTeam} thread in Discord.
          </p>
        )
      )}
      {active && !side && <p>Choose a spread to try a sample pick.</p>}
      {active && side && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(save(side, Number(amount)));
          }}
        >
          <label>
            Play money on {side === "away" ? m.awayTeam : m.homeTeam}
            <input
              aria-label="Play money amount"
              className="gh-input"
              type="number"
              step="1"
              required
              min="1"
              max={available}
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setError("");
              }}
            />
          </label>
          <button className="gh-btn" disabled={available < 1}>
            Lock sample pick
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  );
}
export function Picks({
  room,
  setRoom,
  live,
  target,
  memberWeek,
}: {
  room: SeasonData;
  setRoom: (v: SeasonData) => void;
  live?: Live;
  target: string;
  memberWeek?: MemberWeek;
}) {
  const viewer = live ? live.viewer : "sample";
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const all = (room.genesisPicks?.matchups || []).filter(
    (m) => !cpuMatch(room, m),
  );
  const selected = all.find((m) => encodeURIComponent(m.id) === target);
  const [tab, setTab] = useState(
    live?.genesis && target === "leaderboard"
      ? "Leaderboard"
      : live?.genesis && viewer && target === "mine"
        ? "My picks"
        : selected?.status === "settled" || selected?.status === "voided"
          ? "Results"
          : "Lines",
  );
  const [history, setHistory] = useState(
    !!selected && !thisWeek(room, selected),
  );
  const scoped = live?.genesis && (tab === "Lines" || tab === "My picks");
  const week = room.periodLabel?.trim() || formatWeekLabel(room.currentWeek);
  const slate =
    memberWeek ?? (live?.genesis ? currentDynastyWeek(room, week) : null);
  const finalGames = new Set(
    slate?.games
      .filter((g) => g.final)
      .map((g) => [teamKey(g.away), teamKey(g.home)].sort().join("|")),
  );
  function ended(m: GenesisPickMatchup) {
    return (
      m.status === "open" &&
      thisWeek(room, m) &&
      finalGames.has(
        [teamKey(m.awayTeam), teamKey(m.homeTeam)].sort().join("|"),
      )
    );
  }
  const priority = (m: GenesisPickMatchup) =>
    live?.genesis &&
    tab === "Lines" &&
    thisWeek(room, m) &&
    gameStatus(m, live.team, viewer) === "open" &&
    !ended(m)
      ? 1
      : 0;
  const board = genesisBankrollRows(room);
  const mine = board.find((row) => row.discordUserId === viewer);
  const available = viewer ? genesisAvailableBankroll(room, viewer) : 0;
  const filtered = all
    .filter((m) => !scoped || history || thisWeek(room, m))
    .filter((m) =>
      tab === "My picks"
        ? !!viewer && !!m.picks[viewer]
        : tab === "Results"
          ? ["settled", "voided"].includes(m.status)
          : ["open", "locked"].includes(m.status),
    )
    .sort(
      (a, b) =>
        Number(b === selected) - Number(a === selected) ||
        priority(b) - priority(a) ||
        b.createdAt.localeCompare(a.createdAt),
    );
  return (
    <>
      {notice && (
        <div className="wager-notice" role="status">
          {notice}
          <button onClick={() => setNotice("")} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      {viewer ? (
        <div className="gh-wallet" aria-live="polite">
          {[
            ["Available", available],
            ["Pending", mine?.pendingWagers ?? 0],
            ["Bankroll", mine?.bankroll ?? GENESIS_STARTING_BANKROLL],
          ].map(([k, v]) => (
            <div className="gh-panel" key={k}>
              <span className="gh-label">{k}</span>
              <b>${v}</b>
            </div>
          ))}
        </div>
      ) : live?.genesis ? (
        <details className="pl-link" open={target === "link"}>
          <summary>Link Discord to see your picks and balance</summary>
          <p>
            Run <code>/link</code> in the Genesis Discord server. Open the
            private link, sign in with your season account and return here. You
            can still check in on the site.
          </p>
        </details>
      ) : (
        <Link className="gh-btn" href="/link-discord">
          Link Discord to see your picks
        </Link>
      )}
      {live?.genesis && (
        <Link className="gh-btn pl-markets" href="/markets">
          Parlays, futures &amp; betting stats →
        </Link>
      )}
      {live?.genesis && (
        <Link className="gh-btn pl-markets" href="/markets?view=model">
          Weekly model report →
        </Link>
      )}
      <div className="gh-row gh-actions">
        <div className="gh-buttons">
          {[
            "Lines",
            ...(viewer ? ["My picks"] : []),
            "Results",
            "Leaderboard",
          ].map((t) => (
            <button
              className="gh-ghost"
              key={t}
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
        {scoped && (
          <label className="pl-weeks">
            <input
              type="checkbox"
              checked={history}
              onChange={(e) => setHistory(e.target.checked)}
            />{" "}
            Include past weeks
          </label>
        )}
        {live?.owner && (
          <Link
            className="gh-btn"
            href={
              "/season/room/" +
              encodeURIComponent(live.seasonId) +
              "#matchup-form"
            }
          >
            Manage lines
          </Link>
        )}
      </div>
      {tab === "Leaderboard" ? (
        <section className="gh-board">
          <div className="gh-rank gh-head">
            <span>#</span>
            <span>Coach</span>
            <span>Pending</span>
            <span>Bankroll</span>
          </div>
          {board.map((row, i) => (
            <div className="gh-rank" key={row.discordUserId}>
              <span>{i + 1}</span>
              <b>
                {row.discordUserId === viewer ? "You" : row.discordUsername}
              </b>
              <span>${row.pendingWagers}</span>
              <strong>${row.bankroll}</strong>
            </div>
          ))}
          {!board.length && (
            <p className="gh-empty">Standings appear after the first pick.</p>
          )}
        </section>
      ) : (
        <div className="gh-lines">
          {filtered.map((m) => (
            <Line
              key={m.id}
              live={
                live && {
                  ...live,
                  saved:
                    thisWeek(room, m) && live.saved
                      ? (id, pick, synced) => {
                          live.saved?.(id, pick, synced);
                          setNotice(
                            `Locked · ${pick.side === "away" ? m.awayTeam : m.homeTeam} · $${pick.wager}${synced ? " · Discord synced" : " · Discord update pending"}`,
                          );
                        }
                      : undefined,
                }
              }
              match={m}
              ended={ended(m)}
              available={available}
              viewer={viewer}
              save={(side, wager) => {
                if (live || !viewer) return "Use the Discord thread.";
                const result = saveGenesisPick(room, m.id, {
                  side,
                  wager,
                  discordUserId: viewer,
                  discordUsername: "You",
                  pickedAt: new Date().toISOString(),
                });
                if (!result.ok) return result.error;
                setRoom(result.seasonData);
                return "";
              }}
            />
          ))}
          {!filtered.length && (
            <p className="gh-empty">
              {tab === "My picks"
                ? scoped && !history
                  ? "No picks this week. Select Lines to see available games."
                  : "No picks saved yet."
                : tab === "Results"
                  ? "No results yet."
                  : scoped && !history
                    ? "No lines posted for this week. Check Results for completed games."
                    : "No open or locked lines."}
            </p>
          )}
        </div>
      )}
      <p className="gh-note">
        {live?.genesis
          ? "Once you submit here or in Discord, your team and wager are final on both."
          : "Picks lock when submitted."}{" "}
        Pending wagers reserve play money until the result is final.
      </p>
    </>
  );
}
