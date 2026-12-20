"use client";
import { useState } from "react";
import Link from "next/link";
import { teamColor, teamConferenceWithOverrides } from "@/lib/cfbTeams";
import {
  formatWeekLabel,
  type SeasonData,
  type GenesisPickMatchup,
  type GenesisPickSide,
} from "@/lib/season";
import {
  genesisBankrollRows,
  genesisAvailableBankroll,
  GENESIS_STARTING_BANKROLL,
  saveGenesisPick,
} from "@/lib/pickLedger";

export type Live = { seasonId: string; owner: boolean; viewer?: string };
const initials: Record<string, string> = {
  Baylor: "BU",
  Houston: "UH",
  Tennessee: "T",
  Missouri: "M",
  Illinois: "I",
  "NC State": "NC",
};
export function Team({ name }: { name: string }) {
  const symbol =
    initials[name] ||
    (name.toUpperCase() === name
      ? name.slice(0, 3)
      : name
          .split(/\s+/)
          .map((w) => w[0])
          .join("")
          .slice(0, 3));
  return (
    <span className="gh-team">
      <span
        aria-hidden="true"
        style={{ backgroundColor: teamColor(name) || "#31343a" }}
      >
        {symbol}
      </span>
      {name}
    </span>
  );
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
  live,
  viewer,
  available,
  save,
}: {
  match: GenesisPickMatchup;
  live?: Live;
  viewer?: string;
  available: number;
  save: (side: GenesisPickSide, amount: number) => string;
}) {
  const [side, setSide] = useState<GenesisPickSide | null>(null);
  const [amount, setAmount] = useState("25");
  const [error, setError] = useState("");
  const pick = viewer ? m.picks[viewer] : undefined;
  const active = !live && !pick && m.status === "open";
  const sides = ["away", "home"] as const;
  return (
    <article className="gh-panel gh-market">
      <div className="gh-row">
        <span className="gh-label">
          {m.stage || formatWeekLabel(m.seasonWeek ?? 0)} · {m.seasonYear}
        </span>
        <span
          className={
            "gh-label " + (m.status === "open" && !pick ? "gh-green" : "")
          }
        >
          {m.status === "settled"
            ? "Final"
            : pick && m.status === "open"
              ? "Pick saved"
              : m.status}
        </span>
      </div>
      {sides.map((t) => {
        const team = t === "away" ? m.awayTeam : m.homeTeam;
        const value = spread(t === "away" ? m.awayLine : -m.awayLine);
        return (
          <div key={t} className="gh-row gh-side">
            <Team name={team} />
            {m.status === "settled" && (
              <strong>
                {t === "away" ? m.finalAwayScore : m.finalHomeScore}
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
          {spread(pick.side === "away" ? m.awayLine : -m.awayLine)}{" "}
          {pick.wager ? " · $" + pick.wager : ""}{" "}
          {m.status === "settled" && m.atsWinner && m.atsWinner !== "push"
            ? m.atsWinner === pick.side
              ? " · Won"
              : " · Lost"
            : ""}
        </p>
      )}
      {live && m.status === "open" && !pick && (
        <p>Make your pick in the Discord game thread.</p>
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
}: {
  room: SeasonData;
  setRoom: (v: SeasonData) => void;
  live?: Live;
  target: string;
}) {
  const viewer = live ? live.viewer : "sample";
  const all = room.genesisPicks?.matchups || [];
  const selected = all.find((m) => encodeURIComponent(m.id) === target);
  const [tab, setTab] = useState(
    selected?.status === "settled" || selected?.status === "voided"
      ? "Results"
      : "Lines",
  );
  const board = genesisBankrollRows(room);
  const mine = board.find((row) => row.discordUserId === viewer);
  const available = viewer ? genesisAvailableBankroll(room, viewer) : 0;
  const filtered = all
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
        b.createdAt.localeCompare(a.createdAt),
    );
  return (
    <>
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
      ) : (
        <Link className="gh-btn" href="/link-discord">
          Link Discord to see your picks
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
              live={live}
              match={m}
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
                ? "No picks saved yet."
                : tab === "Results"
                  ? "No results yet."
                  : "No open or locked lines."}
            </p>
          )}
        </div>
      )}
      <p className="gh-note">
        Picks lock when submitted. Pending amounts come out of your available
        play money until the result is final.
      </p>
    </>
  );
}
