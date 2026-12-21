"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Anton } from "next/font/google";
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
const tabs = ["home", "draft", "weekly", "picks"] as const;
type Tab = (typeof tabs)[number];
const labels = ["Home", "Draft", "Weekly", "Betting"];
const art = {
  draft: (
    <>
      <rect x="5" y="5" width="16" height="18" rx="2" />
      <rect x="9" y="2" width="8" height="5" rx="1.7" fill="var(--tile)" />
      <path d="m9 13 2 2 5-5M9 19h8" />
    </>
  ),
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
  playerName,
  memberWeek,
}: {
  initialRoom: SeasonData;
  live?: Live;
  start?: Tab;
  commissioner?: boolean;
  genesis?: boolean;
  weekTools?: boolean;
  playerName?: string;
  memberWeek?: MemberWeek;
}) {
  const [room, setRoom] = useState(initialRoom);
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
  const snapshot = memberWeek ?? currentDynastyWeek(room, week);
  const ready =
    memberWeek?.ready ??
    room.readyPlayerIdsByWeek[room.currentWeek]?.length ??
    0;
  const matches = (room.genesisPicks?.matchups ?? []).filter(
    (m) =>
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
      name: "draft",
      title: "Draft room",
      desc: live
        ? "Draft order, team selections and saved rooms."
        : "Review team selections or run a mock draft.",
      status: started
        ? picked.length + " of " + room.players.length + " selected"
        : room.sourceDraftId
          ? "Draft complete"
          : "Team directory",
    },
    {
      name: "weekly",
      title: "Weekly hub",
      desc: "Readiness, extensions and Discord updates.",
      status:
        ready +
        " of " +
        room.players.length +
        " ready" +
        (genesis ? (memberWeek ? " · RTA + game" : " · RTA only") : ""),
    },
    {
      name: "picks",
      title: commissioner ? "Sportsbook" : "Genesis Picks",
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
  const player = mine.length === 1 ? mine[0] : null;
  const myGame = player?.team
    ? list.find((g) => g.away === player.team || g.home === player.team)
    : undefined;
  const checkedIn =
    !!player &&
    !!room.readyPlayerIdsByWeek[room.currentWeek]?.includes(player.id);
  return (
    <div className={genesis ? "gh genesis" : "gh " + display.variable}>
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
      <main className="gh-wrap">
        {genesis && <DashboardBar canManage={weekTools} />}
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
        {tab === "home" && (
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
                    {room.players.length} coaches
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
            {player?.team && (
              <div className="gd-team">
                <div>
                  <small>My team</small>
                  <Team name={player.team} />
                </div>
                <div>
                  <small>{week}</small>
                  <strong>
                    {myGame
                      ? myGame.away === player.team
                        ? "at " + myGame.home
                        : "vs " + myGame.away
                      : "Schedule"}
                  </strong>
                  {myGame?.final && (
                    <span>
                      Final ·{" "}
                      {myGame.away === player.team
                        ? myGame.final
                        : myGame.final.split("–").reverse().join("–")}
                    </span>
                  )}
                  {!myGame && <span>Check the weekly hub</span>}
                </div>
                <a href={weeklyLink}>
                  {checkedIn ? "Checked in on RTA" : "My check-in"}{" "}
                  <Icon name="arrow" />
                </a>
              </div>
            )}
            {genesis && live && !viewer && (
              <p className="gh-panel my-4 text-sm">
                To use the RTA bot, run <strong>/link</strong> in the Genesis
                Discord server while signed into this season account. You can
                check in here anytime.
              </p>
            )}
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
                              (100 * ready) / Math.max(1, room.players.length) +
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
                    <Team name={away} />
                    <small>at</small>
                    <Team name={home} />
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
                        <b>{final}</b> Final
                      </>
                    ) : match?.status === "open" ? (
                      <span>
                        {viewer && match.picks[viewer]
                          ? "Pick saved"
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
        )}
        {tab !== "home" && (
          <div className="gh-page-heading">
            <div className="gh-kicker">
              <i />
              {name} &nbsp; / &nbsp; {room.seasonYear}
            </div>
            <h1>
              {tab === "draft"
                ? "Draft room"
                : tab === "weekly"
                  ? "Weekly hub"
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
              live={live}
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
