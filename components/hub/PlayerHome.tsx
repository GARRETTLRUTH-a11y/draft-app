import { advancePolicy } from "@/lib/advancePolicy";
import { PlayerLink } from "./PlayerLink";
import { Broadcasts, Install } from "./GenesisApp";
import { ExtensionButton } from "./ExtensionButton";
import { cpuAt } from "@/lib/autopilot";
import { SchoolName, Scores, ScheduleKey, TeamLogo } from "@/components/School";
import { useState } from "react";
import type { CSSProperties } from "react";

import type { NewsFeed } from "@/lib/newsroom";
import { useCommissionerFeed } from "./useCommissionerFeed";
import { currentNews, teamProfile, teamFinal } from "@/lib/playerDashboard";
import { TrophyCase } from "./TrophyCase";
import "./player-dashboard.css";
import type { MemberWeek } from "@/lib/memberWeek";
import { teamKey, currentDynastyWeek } from "@/lib/dynasty";
import {
  formatAdvanceWindow,
  formatWeekLabel,
  type SeasonData,
  type SeasonPlayer,
} from "@/lib/season";
import { genesisAvailableBankroll } from "@/lib/pickLedger";
import {
  discordThread,
  gameStatus,
  plays,
  schedule,
  activeRoster,
} from "@/lib/playerWeek";
import { Team } from "./Sections";
import { WeeklyHighlights } from "./WeeklyHighlights";

const shapes = {
  check: "M4 12l5 5L20 6",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2",
  ready:
    "M8 5H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M8 2h8v5H8zM8 14l3 3 5-6",
  ticket:
    "M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4ZM16 5v2m0 4v2m0 4v2M6 15l6-6M6 9h.1M12 15h.1",
};
function Mark({ icon }: { icon: keyof typeof shapes }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={shapes[icon]} />
    </svg>
  );
}
function kickoffLabel(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}
type Props = {
  guild?: string;
  room: SeasonData;
  player?: SeasonPlayer;
  viewer?: string;
  memberWeek?: MemberWeek;
  checkIn: string;
};
export function PlayerHome({
  guild,
  room,
  player,
  viewer,
  memberWeek: feed,
  checkIn,
}: Props) {
  const memberWeek =
    feed?.stage === room.currentWeek && feed.year === room.seasonYear
      ? feed
      : undefined;
  const [filter, setFilter] = useState("All");
  const week = room.periodLabel?.trim() || formatWeekLabel(room.currentWeek);
  const team = player?.team;
  const { result, busy, refresh } = useCommissionerFeed<NewsFeed>(
    "/api/genesis/newsroom",
  );
  const news = currentNews(result, room);
  const profile = teamProfile(room, player, news);
  const activePlayers = room.players.filter(
    (p) => !cpuAt(room, p.team, room.currentWeek),
  );
  const snapshot = memberWeek ?? currentDynastyWeek(room, week);
  const games = schedule(room, snapshot?.games ?? [], team, viewer);
  const mine = games.find((g) => plays(team, g.away, g.home));
  const kickoff =
    mine?.match?.status === "open" && !mine.final ? mine.match : null;
  const offer =
    kickoff?.kickoffProposal?.status === "pending"
      ? kickoff.kickoffProposal
      : null;
  const thread = mine?.match
    ? discordThread(
        guild,
        mine.match.threadId,
        offer?.messageId ?? mine.match.kickoffScheduleMessageId,
      )
    : null;
  const assigned = activeRoster(room);
  const bye = team && memberWeek?.byes?.includes(team);
  const ids = room.readyPlayerIdsByWeek[room.currentWeek] ?? [];
  const checked = player && ids.includes(player.id);
  const ready = checked || memberWeek?.readyInGame;
  const count =
    memberWeek?.ready ?? activePlayers.filter((p) => ids.includes(p.id)).length;
  const auto = cpuAt(room, team, room.currentWeek);
  const away = !!mine && teamKey(team) === teamKey(mine.away);
  const finalScore = teamFinal(mine?.final, away);
  const opponent = mine ? (away ? mine.home : mine.away) : "";
  const extension = room.extensionRequests.find(
    (r) =>
      r.playerId === player?.id &&
      r.week === room.currentWeek &&
      r.status !== "denied",
  );
  const open = games.filter(
    (g) => !g.final && g.match && gameStatus(g.match, team, viewer) === "open",
  );
  const saved = games.filter((g) => viewer && g.match?.picks[viewer]);
  const source =
    player && room.readySourcesByWeek?.[room.currentWeek]?.[player.id];
  const status = auto
    ? "CPU* · Autopilot"
    : checked
      ? "Ready · " +
        (source || "RTA") +
        (memberWeek?.readyInGame && source !== "In game" ? " + game" : "")
      : memberWeek?.readyInGame
        ? "Ready in game"
        : extension?.status === "pending"
          ? "Extension requested"
          : extension
            ? "Extension granted"
            : !player
              ? "Choose your team"
              : player.onVacation
                ? "Away · Vacation"
                : "Check In When Finished";
  const lines = open.length === 1 ? "1 open line" : open.length + " open lines";
  const visible = games.filter(
    (g) => filter === "All" || (filter === "PvP" ? g.pvp : g.final),
  );
  return (
    <>
      <Broadcasts room={room} guild={guild} />
      <div className="pd-grid">
        <section
          className="pd-identity"
          aria-label="My team"
          style={{ "--school": profile?.color ?? "#53452b" } as CSSProperties}
        >
          {profile && (
            <div className="gd-watermark" aria-hidden="true">
              <TeamLogo name={profile.school} size={240} />
            </div>
          )}
          <div className="pd-school">
            <div className="pd-label">
              <span>{room.seasonYear}</span> / {week}{" "}
              {profile?.conference && <span> · {profile.conference}</span>}
            </div>
            {profile ? (
              <PlayerLink className="pd-name" href={"/teams" + profile.query}>
                <TeamLogo name={profile.school} size={78} />
                <div>
                  <h1 className={profile.school.length > 12 ? "pd-long" : ""}>
                    {profile.school}
                  </h1>
                  <div>
                    Coach {profile.coach} {auto ? " · CPU*" : ""}
                  </div>
                </div>
              </PlayerLink>
            ) : (
              <>
                <h1>Genesis Dynasty</h1>
                <PlayerLink href={checkIn}>
                  Claim your school to personalize this page →
                </PlayerLink>
              </>
            )}
            {profile && (
              <dl className="pd-stats">
                {[
                  ["Record", profile.record, "/teams" + profile.query],
                  ["PvP", profile.pvp, "/teams" + profile.query],
                  [
                    "Power",
                    profile.rank ? "#" + profile.rank : null,
                    "/newsroom",
                  ],
                  ["Overall", profile.rating, "/programs" + profile.query],
                  [
                    "Class",
                    profile.classRank ? "#" + profile.classRank : null,
                    "/recruiting" + profile.query,
                  ],
                ].map(([label, value, path]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <PlayerLink
                        href={String(path)}
                        aria-label={label + " " + (value ?? "unavailable")}
                      >
                        {value ?? "—"}
                      </PlayerLink>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {profile && !news && !busy && (
              <button className="pd-retry" onClick={refresh}>
                Team stats unavailable · Retry
              </button>
            )}
          </div>
          {profile && (
            <div className="pd-opponent">
              <div className="pd-game-row">
                {mine ? (
                  <>
                    <PlayerLink
                      className="pd-opp"
                      href={"/gameday" + profile.query}
                    >
                      <span className="pd-label">
                        {mine.final
                          ? (finalScore?.result ?? "Final")
                          : mine.match?.neutral
                            ? "Neutral"
                            : away
                              ? "Away"
                              : "Home"}{" "}
                        · {mine.pvp ? "PvP" : "CPU"}
                      </span>
                      <strong>
                        {away && !mine.match?.neutral ? "at" : "vs"}{" "}
                        <SchoolName
                          name={opponent}
                          auto={cpuAt(room, opponent, room.currentWeek)}
                          size={24}
                          player={assigned(opponent)}
                        />
                      </strong>
                    </PlayerLink>
                    {mine.final && (
                      <strong className="pd-final">
                        <Scores
                          final={finalScore?.score ?? mine.final}
                          first={!auto}
                          second={assigned(opponent)}
                        />
                      </strong>
                    )}
                    {thread ? (
                      <PlayerLink
                        className="pd-thread"
                        href={thread}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {offer
                          ? "Review Kickoff"
                          : !mine.final &&
                              kickoff &&
                              !kickoff.scheduledKickoffAt
                            ? "Set Kickoff"
                            : "Game Thread"}
                        <Mark icon="arrow" />
                      </PlayerLink>
                    ) : (
                      <PlayerLink
                        className="pd-thread"
                        href={"/gameday" + profile.query}
                      >
                        {mine.final ? "Recap" : "Preview"} →
                      </PlayerLink>
                    )}
                  </>
                ) : (
                  <>
                    <strong>
                      {bye
                        ? "Bye Week"
                        : snapshot
                          ? "No matchup listed"
                          : "Schedule pending"}
                    </strong>
                    <PlayerLink
                      className="pd-thread"
                      href={"/teams" + profile.query}
                    >
                      Schedule →
                    </PlayerLink>
                  </>
                )}
              </div>
              {kickoff && (offer || kickoff.scheduledKickoffAt) && (
                <div className="pl-kickoff">
                  {kickoff.scheduledKickoffAt && (
                    <strong>
                      Kickoff ·{" "}
                      <time dateTime={kickoff.scheduledKickoffAt}>
                        {kickoffLabel(kickoff.scheduledKickoffAt)}
                      </time>
                    </strong>
                  )}
                  {offer && (
                    <span>
                      {kickoff.scheduledKickoffAt
                        ? "Proposed change"
                        : "Proposed kickoff"}{" "}
                      ·{" "}
                      {offer.choices ? (
                        offer.wallLabel + " · Waiting for time zone"
                      ) : (
                        <>
                          <time dateTime={offer.at}>
                            {kickoffLabel(offer.at)}
                          </time>{" "}
                          · {Object.keys(offer.votes).length}/2 confirmed
                        </>
                      )}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
        <WeeklyHighlights
          news={news}
          key={room.seasonYear + "-" + room.currentWeek + "-" + !!news}
        />
        <div className="pd-week">
          <div className="pl-advance">
            <Mark icon="clock" />
            <span>Next Advance</span>
            <strong>
              {room.advanceWindow
                ? formatAdvanceWindow(room.advanceWindow)
                : "Time to be announced"}
            </strong>
          </div>
          <section className="pl-actions" aria-label="This Week’s Tasks">
            <article className="pl-task">
              <div className="pl-title">
                <Mark icon="ready" />
                <h2>Ready To Advance</h2>
              </div>
              <p>{advancePolicy}</p>
              <div className="pl-metric">
                <b className={ready ? "pl-done" : ""}>
                  {ready && <Mark icon="check" />}
                  {status}
                </b>
                <span>
                  {count} of {activePlayers.length} ready
                </span>
              </div>
              <progress
                max={activePlayers.length || 1}
                value={count}
                aria-label="Coaches ready to advance"
              />
              <div className="pl-buttons">
                <PlayerLink
                  className={"pl-go" + (ready ? " pl-quiet" : "")}
                  href={checkIn}
                >
                  {auto || ready
                    ? "View Check-Ins"
                    : player
                      ? "Check In"
                      : "Claim Team"}{" "}
                  <Mark icon="arrow" />
                </PlayerLink>
                {player && !auto && !ready ? (
                  <ExtensionButton
                    key={
                      room.seasonYear + "-" + room.currentWeek + "-" + player.id
                    }
                    room={room}
                    player={player}
                  />
                ) : (
                  <span>{memberWeek ? "RTA + game" : "RTA only"}</span>
                )}
              </div>
            </article>
            <article className="pl-task">
              <div className="pl-title">
                <Mark icon="ticket" />
                <h2>Betting</h2>
              </div>
              <div className="pl-metric">
                <b className={saved.length && !open.length ? "pl-done" : ""}>
                  {open.length
                    ? lines
                    : saved.length
                      ? "Picks Saved"
                      : "No Open Lines"}
                </b>
                <span>
                  {viewer
                    ? "$" +
                      genesisAvailableBankroll(room, viewer) +
                      " available"
                    : "Play Money"}
                </span>
              </div>
              <div
                className="pd-bet-line"
                aria-hidden="true"
                hidden={!saved.length}
              >
                {!!saved.length && (
                  <i
                    style={{
                      width:
                        (100 * saved.length) / (saved.length + open.length) +
                        "%",
                    }}
                  />
                )}
              </div>
              <div className="pl-buttons">
                <PlayerLink
                  className={"pl-go" + (!open.length ? " pl-quiet" : "")}
                  href="#picks"
                >
                  {open.length ? "Review Lines" : "View Betting"}{" "}
                  <Mark icon="arrow" />
                </PlayerLink>
                {viewer ? (
                  <PlayerLink href="#picks/mine">
                    My Picks ({saved.length})
                  </PlayerLink>
                ) : (
                  <PlayerLink href="#picks/link">Link Discord</PlayerLink>
                )}
              </div>
            </article>
          </section>
        </div>
      </div>
      {profile && (
        <div className="pd-links" role="group" aria-label="My program">
          <PlayerLink href={"/teams" + profile.query}>Schedule</PlayerLink>
          <PlayerLink href={"/programs" + profile.query}>Roster</PlayerLink>
          <PlayerLink href={"/recruiting" + profile.query}>
            Recruiting
            {profile.commits != null && (
              <span>
                {profile.commits} {profile.commits === 1 ? "commit" : "commits"}
              </span>
            )}
          </PlayerLink>
          <PlayerLink href={"/stats" + profile.query}>Stats</PlayerLink>
          <PlayerLink href={"/history" + profile.query + "#rivalries"}>
            Rivalries
          </PlayerLink>
          <button
            type="button"
            onClick={() => {
              const heading = document.getElementById("pd-trophy-title");
              heading?.focus({ preventScroll: true });
              heading?.scrollIntoView({ block: "start" });
            }}
          >
            Trophy Case
          </button>
        </div>
      )}
      <div className={profile ? "pd-lower" : "pd-unassigned"}>
        <section aria-label="Weekly matchups">
          <div className="pl-list-head">
            <h2>Matchups</h2>
            <div
              className="pl-filter"
              role="group"
              aria-label="Filter matchups"
            >
              {["All", "PvP", "Final"].map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          <ScheduleKey />
          <div className="gh-board">
            {!visible.length && (
              <p className="gh-empty" role="status">
                {filter === "All"
                  ? "No matchups posted for " + week + "."
                  : filter === "Final"
                    ? "No final scores yet."
                    : "No player matchups this week."}
              </p>
            )}
            {visible.map(({ away, home, final, match, pvp }) => {
              const awayPlayer = pvp || assigned(away),
                homePlayer = pvp || assigned(home);
              const state = match && gameStatus(match, team, viewer);
              const label =
                match?.ruling && state === "locked"
                  ? match.ruling.kind === "replay"
                    ? "Replay"
                    : "In review"
                  : state === "saved"
                    ? "Pick locked"
                    : state === "own"
                      ? "Your game"
                      : state === "open"
                        ? "Open line"
                        : state === "locked"
                          ? "Locked"
                          : state === "settled"
                            ? "Final"
                            : "Scheduled";
              const Wrap = match ? "a" : "div";
              return (
                <Wrap
                  className="gh-game pl-game"
                  data-mine={plays(team, away, home)}
                  key={match?.id || away + "|" + home}
                  href={
                    match ? "#picks/" + encodeURIComponent(match.id) : undefined
                  }
                >
                  <div className="gh-pair">
                    <Team
                      auto={cpuAt(room, away, room.currentWeek)}
                      name={away}
                      player={awayPlayer}
                    />
                    <small>{match?.neutral ? "vs" : "at"}</small>
                    <Team
                      auto={cpuAt(room, home, room.currentWeek)}
                      name={home}
                      player={homePlayer}
                    />
                  </div>
                  <div className="pl-type">
                    {match?.isGameOfWeek
                      ? "★ Game Of The Week"
                      : pvp
                        ? "PvP"
                        : "CPU"}
                  </div>
                  <div className="gh-line">
                    {final ? (
                      <Scores
                        final={final}
                        first={awayPlayer}
                        second={homePlayer}
                      />
                    ) : (
                      match?.displayLine
                    )}
                  </div>
                  <div
                    className={
                      "gh-result" +
                      (!final && state === "open" ? " pl-open" : "")
                    }
                  >
                    {final ? "Final" : label}
                    {match && <Mark icon="arrow" />}
                  </div>
                </Wrap>
              );
            })}
          </div>
        </section>
        <aside className="pd-sidebar">
          {profile && (
            <TrophyCase
              name={profile.coach}
              school={profile.school}
              season={room.seasonYear}
            />
          )}
          <section className="pd-desk">
            <h2>League Desk</h2>
            <Install />
            {[
              ["Depth Chart", "/programs?view=depth"],
              ["Player Tracker", "/programs?view=tracker"],
              ["Recruiting Intelligence", "/programs?view=scouting"],
              ["SportsCenter", "/sportscenter"],
              ["Game Day", "/gameday"],
              ["Power Rankings", "/newsroom"],
              ["Weekly Awards", "/awards"],
              ["Recruiting Updates", "/recruiting#updates"],
            ].map(([title, url]) => (
              <PlayerLink key={url} href={url}>
                {title}
                <span>→</span>
              </PlayerLink>
            ))}
          </section>
        </aside>
      </div>
    </>
  );
}
