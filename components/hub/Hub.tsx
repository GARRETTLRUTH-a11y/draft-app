"use client";

import { cpuAt, cpuMatch } from "@/lib/autopilot";
import { activeRoster } from "@/lib/playerWeek";
import { Scores, ScheduleKey } from "@/components/School";
import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Anton } from "next/font/google";
import { PlayerNav } from "./PlayerNav";
import { teamColor } from "@/lib/cfbTeams";
import { PlayerHome } from "./PlayerHome";
import { DashboardBar } from "./DashboardBar";
import type { MemberWeek } from "@/lib/memberWeek";
import { SampleRoom } from "@/app/dynasty-preview/SampleRoom";
import { formatWeekLabel, type SeasonData } from "@/lib/season";
import { currentDynastyWeek } from "@/lib/dynasty";
import { genesisAvailableBankroll } from "@/lib/pickLedger";
import { Picks, Draft, Team, type Live } from "./Sections";
import "./hub.css";

const display = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--hub-display",
});
const tabs = ["home", "weekly", "picks", "draft"] as const;
type Tab = (typeof tabs)[number];
const labels = ["Home", "RTA", "Betting", "Draft"];
const art = {
  weekly: (
    <>
      <rect x="3" y="5" width="20" height="18" rx="3" />
      <path d="M8 2v6m10-6v6M3 11h20m-14 6 3 3 5-6" />
    </>
  ),
  picks: (
    <>
      <path d="M2 6h22v5a2.5 2.5 0 0 0 0 5v5H2v-5a2.5 2.5 0 0 0 0-5ZM17 6v2m0 4v3m0 4v2M7 16l5-5M7 11h.2M12 16h.2" />
    </>
  ),
  arrow: <path d="M4 13h17m-7-7 7 7-7 7" />,

  people: (
    <>
      <circle cx="10" cy="9" r="4" />
      <path d="M3 21v-2c0-5 14-5 14 0v2m0-16c5 0 5 8 0 8m2 2c3 1 4 2 4 6" />
    </>
  ),
  reset: (
    <>
      <path d="M4 12a9 9 0 1 1 2 7M4 5v7h7" />
    </>
  ),
};
function Icon({ name }: { name: keyof typeof art }) {
  return (
    <svg
      viewBox="0 0 26 26"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {art[name]}
    </svg>
  );
}
function Brand() {
  return (
    <a className="gh-brand" href="#home" aria-label="Genesis home">
      <i className="gh-trophy" aria-hidden="true" />
      <span>GENESIS</span>
    </a>
  );
}
export function Hub({
  initialRoom,
  live,
  start = "home",
  commissioner = false,
  genesis = false,
  weekTools = false,
  adminActive = false,
  playerName,
  memberWeek,
}: {
  initialRoom: SeasonData;
  live?: Live;
  start?: Tab;
  commissioner?: boolean;
  genesis?: boolean;
  weekTools?: boolean;
  adminActive?: boolean;
  playerName?: string;
  memberWeek?: MemberWeek;
}) {
  const [sample, setRoom] = useState(initialRoom);
  const room = live ? initialRoom : sample;
  const [tab, setTab] = useState<Tab>(start);
  const [reset, setReset] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [started, setStarted] = useState(false);
  const [target, setTarget] = useState("");
  useEffect(() => {
    function navigate() {
      const [name, match] = location.hash.slice(1).split("/");
      setTab(tabs.find((t) => t === name) ?? start);
      setTarget(match || "");
      setConfirm(false);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    navigate();
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, [start]);
  const week = room.periodLabel?.trim() || formatWeekLabel(room.currentWeek);
  const activePlayers = room.players.filter(
    (p) => !cpuAt(room, p.team, room.currentWeek),
  );
  const snapshot = memberWeek ?? currentDynastyWeek(room, week);
  const ready =
    memberWeek?.ready ??
    room.readyPlayerIdsByWeek[room.currentWeek]?.filter((id) =>
      activePlayers.some((p) => p.id === id),
    ).length ??
    0;
  const matches = (room.genesisPicks?.matchups ?? []).filter(
    (m) =>
      !cpuMatch(room, m) &&
      m.seasonYear === room.seasonYear &&
      (m.seasonWeek != null
        ? m.seasonWeek === room.currentWeek
        : m.stage === week),
  );
  const viewer = live ? live.viewer : "sample";
  const open = matches.filter(
    (m) => m.status === "open" && (!viewer || !m.picks[viewer]),
  ).length;
  const cards = [
    {
      name: "weekly",
      title: "Ready to advance",
      desc: "Readiness, extensions and Discord updates.",
      status:
        ready +
        " of " +
        activePlayers.length +
        " ready" +
        (genesis ? (memberWeek ? " · RTA + game" : " · RTA only") : ""),
    },
    {
      name: "picks",
      title: commissioner ? "Sportsbook" : "Betting",
      desc: commissioner
        ? "PvP spreads, moneylines and totals."
        : "Betting lines, your picks and the leaderboard.",
      status: commissioner
        ? "Dynasty preview"
        : open + " open " + (open === 1 ? "line" : "lines"),
    },
  ] as const;
  const games = matches
    .filter((m) => m.status !== "voided")
    .map((m) => ({
      away: m.awayTeam,
      home: m.homeTeam,
      final:
        m.status === "settled" &&
        m.finalAwayScore != null &&
        m.finalHomeScore != null
          ? m.finalAwayScore + "–" + m.finalHomeScore
          : null,
      match: m,
    }));
  const extra = (snapshot?.games || [])
    .filter(
      (g) =>
        !games.some(
          (r) =>
            (r.away === g.away && r.home === g.home) ||
            (r.away === g.home && r.home === g.away),
        ),
    )
    .map((g) => ({ ...g, match: null }));
  const assigned = activeRoster(room);
  const list = [...games, ...extra].sort(
    (a, b) =>
      Number(!!b.match?.isGameOfWeek) - Number(!!a.match?.isGameOfWeek) ||
      Number(!!a.final) - Number(!!b.final),
  );
  const name = live ? room.seasonTitle : "Genesis Dynasty";
  const roomUrl = live
    ? "/season/room/" + encodeURIComponent(live.seasonId)
    : "";
  const weeklyLink = live
    ? roomUrl + (genesis ? "?view=player" : "")
    : "#weekly";
  const mine =
    genesis && playerName
      ? room.players.filter(
          (p) => p.name.toLowerCase() === playerName.toLowerCase(),
        )
      : [];
  const player = mine.length === 1 ? mine[0] : undefined;
  const member = genesis && live;
  return (
    <div
      style={
        member
          ? ({
              "--club": teamColor(player?.team) || "#b7974c",
            } as React.CSSProperties)
          : undefined
      }
      className={
        member
          ? "gh genesis pl-hub"
          : genesis
            ? "gh genesis"
            : "gh " + display.variable
      }
    >
      {member ? (
        <PlayerNav active={tab} checkIn={weeklyLink} />
      ) : (
        <header className="gh-top">
          <div className="gh-wrap gh-bar">
            {genesis ? (
              <a
                href="#home"
                aria-label="Genesis Dynasty home"
                className="genesis-logo"
              />
            ) : (
              <Brand />
            )}
            <nav aria-label="League sections">
              {tabs.map((t, i) => (
                <a
                  key={t}
                  aria-current={tab === t ? "page" : undefined}
                  href={
                    t === "picks" && commissioner
                      ? "/sportsbook"
                      : t === "weekly"
                        ? weeklyLink
                        : "#" + t
                  }
                >
                  {commissioner && t === "picks" ? "Sportsbook" : labels[i]}
                </a>
              ))}
              {commissioner && <Link href="/teams">Teams</Link>}
              {commissioner && <Link href="/recruiting">Recruiting</Link>}
            </nav>
            {live ? (
              <Link className="gh-subtle" href="/league">
                My leagues
              </Link>
            ) : (
              <div className="gh-mode">
                <span>Sample data</span>
                <button
                  aria-label="Reset demo"
                  title="Reset demo"
                  onClick={() => setConfirm(true)}
                >
                  <Icon name="reset" />
                </button>
              </div>
            )}
          </div>
        </header>
      )}
      <main className="gh-wrap">
        {genesis && <DashboardBar admin={adminActive} canManage={weekTools} />}
        {confirm && (
          <aside role="alert" className="gh-reset">
            Reset sample check-ins, mock draft and picks?
            <div>
              <button onClick={() => setConfirm(false)}>Cancel</button>
              <button
                className="gh-btn"
                onClick={() => {
                  setRoom(initialRoom);
                  setPicked([]);
                  setStarted(false);
                  setConfirm(false);
                  setReset((v) => v + 1);
                }}
              >
                Reset all
              </button>
            </div>
          </aside>
        )}
        {tab === "home" &&
          (member ? (
            <PlayerHome
              guild={live?.guild}
              room={room}
              player={player}
              memberWeek={memberWeek}
              viewer={viewer}
              checkIn={weeklyLink}
            />
          ) : (
            <>
              <section className="gh-hero">
                <Image
                  src="/genesis-field.webp"
                  alt=""
                  fill
                  unoptimized
                  priority
                />
                <div className="gh-hero-text">
                  <div className="gh-kicker">
                    <i />
                    College Football 27
                  </div>
                  {live && !genesis ? (
                    <h1 className={name.length > 19 ? "long" : ""}>{name}</h1>
                  ) : (
                    <h1 className="gh-wordmark">
                      <span className="sr-only">Genesis Dynasty</span>
                    </h1>
                  )}
                  <div className="gh-meta">
                    <span>{room.seasonYear} Season</span>
                    <b />
                    {week}
                    <b />
                    <span>
                      <Icon name="people" />
                      {activePlayers.length} coaches
                    </span>
                  </div>
                  {commissioner ? (
                    <>
                      <Link className="gh-btn" href="/commissioner">
                        Control center <Icon name="arrow" />
                      </Link>
                      <Link className="gh-api" href="/newsroom">
                        Newsroom <Icon name="arrow" />
                      </Link>
                    </>
                  ) : (
                    <>
                      <a className="gh-btn" href={weeklyLink}>
                        Weekly check-in <Icon name="arrow" />
                      </a>
                    </>
                  )}
                </div>
              </section>
              <div className="gh-cards">
                {cards.map((c) => (
                  <a
                    key={c.name}
                    href={
                      commissioner && c.name === "picks"
                        ? "/sportsbook"
                        : c.name === "weekly"
                          ? weeklyLink
                          : "#" + c.name
                    }
                    className={"gh-card gh-" + c.name}
                  >
                    <div className="gh-row">
                      <span className="gh-symbol">
                        <Icon name={c.name} />
                      </span>
                      <Icon name="arrow" />
                    </div>
                    <h2>{c.title}</h2>
                    <p>{c.desc}</p>
                    <div className="gh-status">
                      <i />
                      {c.status}
                      {c.name === "weekly" && (
                        <span className="gh-meter">
                          <span
                            style={{
                              width:
                                (100 * ready) /
                                  Math.max(1, activePlayers.length) +
                                "%",
                            }}
                          />
                        </span>
                      )}
                      {c.name === "picks" && !commissioner && viewer && (
                        <span className="gh-amount">
                          ${genesisAvailableBankroll(room, viewer)} available
                        </span>
                      )}
                    </div>
                  </a>
                ))}
              </div>
              <div className="gh-row gh-section-heading">
                <h2>{week} matchups</h2>
                <a href="#picks">
                  {commissioner ? "Sample picks" : "View betting lines"}{" "}
                  <Icon name="arrow" />
                </a>
              </div>
              <ScheduleKey />
              <section aria-label="Weekly matchups" className="gh-board">
                {!list.length && (
                  <p className="gh-empty">No matchups posted for {week}.</p>
                )}
                {list.map(({ away, home, final, match }) => (
                  <a
                    className="gh-game"
                    key={match?.id || away + home}
                    href={
                      match
                        ? "#picks/" + encodeURIComponent(match.id)
                        : weeklyLink
                    }
                  >
                    <div className="gh-pair">
                      <Team
                        auto={cpuAt(room, away, room.currentWeek)}
                        name={away}
                        player={!!match || assigned(away)}
                      />
                      <small>at</small>
                      <Team
                        auto={cpuAt(room, home, room.currentWeek)}
                        name={home}
                        player={!!match || assigned(home)}
                      />
                    </div>
                    <div className="gh-line">
                      {match?.isGameOfWeek && (
                        <span className="gh-featured">★ Game of the week</span>
                      )}
                      {match?.displayLine || "—"}
                    </div>
                    <div className="gh-result">
                      {final ? (
                        <>
                          <b>
                            <Scores
                              final={final}
                              first={!!match || assigned(away)}
                              second={!!match || assigned(home)}
                            />
                          </b>{" "}
                          Final
                        </>
                      ) : match?.status === "open" ? (
                        <span>
                          {viewer && match.picks[viewer]
                            ? "Pick locked"
                            : "Picks open"}
                        </span>
                      ) : match?.status === "locked" ? (
                        "Locked"
                      ) : (
                        "Scheduled"
                      )}
                      <Icon name="arrow" />
                    </div>
                  </a>
                ))}
              </section>
            </>
          ))}
        {tab !== "home" && (
          <div className="gh-page-heading">
            <div className="gh-kicker">
              <i />
              {member ? "Genesis Dynasty" : name} &nbsp; / &nbsp;{" "}
              {room.seasonYear}
            </div>
            <h1>
              {tab === "draft"
                ? "Draft room"
                : tab === "weekly"
                  ? "Weekly hub"
                  : member
                    ? "Betting"
                    : "Genesis Picks"}
            </h1>
            <p>
              {tab === "draft"
                ? "Team assignments and draft order"
                : tab === "weekly"
                  ? week + " · Ready to Advance"
                  : week + " · Play money only"}
            </p>
          </div>
        )}
        <div key={reset}>
          {(!member || tab === "draft") && (
            <section hidden={tab !== "draft"}>
              <Draft
                room={room}
                live={live}
                picked={picked}
                setPicked={setPicked}
                started={started}
                setStarted={setStarted}
              />
            </section>
          )}
          {live ? (
            tab === "weekly" && (
              <a href={weeklyLink} className="gh-btn">
                Open season room
              </a>
            )
          ) : (
            <section className="gh-week" hidden={tab !== "weekly"}>
              {commissioner && (
                <Link className="gh-access" href="/weekly-preview">
                  Commissioner · Review Dynasty API data <Icon name="arrow" />
                </Link>
              )}
              <SampleRoom room={room} setRoom={setRoom} />
            </section>
          )}
          {tab === "picks" && (
            <Picks
              room={room}
              setRoom={setRoom}
              live={
                member ? { ...member, team: player?.team, genesis: true } : live
              }
              memberWeek={memberWeek}
              target={target}
              key={target}
            />
          )}
        </div>
        <footer className="gh-footer">
          <strong>GENESIS</strong>
          <span>
            {live
              ? "College Football 27"
              : "Preview only · Changes reset on reload"}
          </span>
        </footer>
      </main>
    </div>
  );
}
