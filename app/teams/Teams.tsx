"use client";
import { SchoolName, Scores, ScheduleKey, TeamLogo } from "@/components/School";
import { useMemberView } from "@/components/hub/MemberView";
import { useState } from "react";
import Link from "next/link";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import type { TeamDashboard, School } from "@/lib/teamDashboard";
import type { CenterResult } from "@/lib/recruiting";
import { Watchlist } from "./Watchlist";

type DashboardData = TeamDashboard & { myTeam?: string | null };
const preference = "genesis:team:preview";
function initialSchool(d: DashboardData) {
  const requested = new URLSearchParams(window.location.search).get("school");
  let last = null;
  try {
    last = localStorage.getItem(preference);
  } catch {}
  const known = (name: string | null) =>
    d.teams.find((t) => t.name === name)?.name;
  return (
    known(requested) ||
    known(d.myTeam ?? null) ||
    ("myTeam" in d ? null : known(last) || known("Baylor")) ||
    d.teams[0].name
  );
}
export function Teams() {
  const { result, login, busy, error, refresh } =
    useCommissionerFeed<DashboardData>("/api/genesis/teams");
  if (login)
    return (
      <section className="gw-setup">
        <div className="gh-kicker">Genesis Dynasty</div>
        <h1>
          Team <em>dashboard</em>
        </h1>
        <p>
          Sign in with your Genesis account to explore team schedules, compare
          opponents and save recruiting watchlists.
        </p>
        <Link
          className="gh-btn"
          href={{
            pathname: "/login",
            query: { redirect: "/teams" + window.location.search },
          }}
        >
          League sign-in →
        </Link>
      </section>
    );
  if (!result)
    return (
      <section aria-live="polite">
        <h2>Team dashboard</h2>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="gh-btn" onClick={refresh}>
              Try again
            </button>
          </>
        ) : (
          <p>Loading teams from Dynasty…</p>
        )}
      </section>
    );
  return (
    <Dashboard key={result.season} d={result} busy={busy} refresh={refresh} />
  );
}
function Dashboard({
  d,
  busy,
  refresh,
}: {
  d: DashboardData;
  busy: boolean;
  refresh: () => void;
}) {
  const member = useMemberView();
  const recruiting = useCommissionerFeed<CenterResult>(
    "/api/genesis/recruiting",
  );
  const [choice, setChoice] = useState(() => initialSchool(d));
  const team = d.teams.find((t) => t.name === choice) ?? d.teams[0];
  function choose(name: string) {
    setChoice(name);
    if (!member)
      try {
        localStorage.setItem(preference, name);
      } catch {}
    const url = new URL(window.location.href);
    url.searchParams.set("school", name);
    url.hash = "";
    window.history.replaceState(window.history.state, "", url);
    window.scrollTo({ top: 0 });
  }
  const board = recruiting.result;
  const next = team.games.find((g) => g.id === team.nextId);
  const current = team.games.find((g) => d.week !== null && g.week === d.week);
  const metrics = [
    ["Record", team.record],
    ["Conference", team.conferenceRecord || "—"],
    ["Overall", team.overall],
    ["Offense", team.offense],
    ["Defense", team.defense],
  ];
  return (
    <>
      <div className="td-controls">
        <div className="gh-kicker">
          <i />
          Team dashboard
        </div>
        <select
          value={team.name}
          aria-label="Select school"
          onChange={(e) => choose(e.target.value)}
        >
          {d.teams.map((t) => (
            <option key={t.name}>{t.name}</option>
          ))}
        </select>
        <button
          className="td-refresh"
          disabled={busy || recruiting.busy}
          onClick={() => {
            refresh();
            recruiting.refresh();
          }}
          aria-label="Refresh team and recruiting data"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            width="18"
            aria-hidden="true"
          >
            <path d="M20 11a8 8 0 1 0 -2 6M20 4v7h-7" />
          </svg>
        </button>
      </div>
      <div className="td-stamp" aria-live="polite">
        {member ? (
          d.myTeam && team.name !== d.myTeam ? (
            <button className="td-text" onClick={() => choose(d.myTeam!)}>
              Back to {d.myTeam} ·{" "}
            </button>
          ) : (
            "Genesis Dynasty · "
          )
        ) : (
          "Commissioner preview · "
        )}
        {busy
          ? "Refreshing…"
          : d.syncedAt
            ? "Dynasty sync " +
              new Date(d.syncedAt).toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
                timeZoneName: "short",
              })
            : "Sync time unknown"}
      </div>
      {!d.fresh && (
        <p className="gw-warning">
          Last available snapshot. Dynasty needs a successful sync within 24
          hours.
        </p>
      )}
      <div className="td-hero">
        <div className="gh-kicker">
          {d.label} · {team.conference}
        </div>
        <h1>
          <TeamLogo name={team.name} size={70} />{" "}
          {team.rank && <em>#{team.rank} </em>}
          {team.name}
          {team.cpu ? " CPU*" : ""}
        </h1>
        <div className="td-sub">
          {team.nickname}
          <span className={team.ready ? "gw-good" : ""}>
            {team.cpu
              ? "Autopilot"
              : team.ready === null
                ? "EA status unknown"
                : team.ready
                  ? "EA · Ready to advance"
                  : "EA · Not ready"}
          </span>
        </div>
        <dl>
          {metrics.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="td-jump">
        <a href="#matchup">Matchup</a>
        <a href="#recruits">Recruiting</a>
        <a href="#schedule">Schedule</a>
        {member && (
          <>
            <Link href={"/programs?school=" + encodeURIComponent(team.name)}>
              Roster & development →
            </Link>
            <Link href={"/gameday?school=" + encodeURIComponent(team.name)}>
              Scout →
            </Link>
            <Link href={"/coaches?school=" + encodeURIComponent(team.name)}>
              Coach résumé →
            </Link>
          </>
        )}
        {member && (
          <Link
            href={
              "/history?school=" + encodeURIComponent(team.name) + "#rivalries"
            }
          >
            Rivalries →
          </Link>
        )}
        {member && (
          <Link href={"/stats?school=" + encodeURIComponent(team.name)}>
            Stat leaders →
          </Link>
        )}
      </div>
      <div className="td-panels">
        <div>
          <section className="td-match" id="matchup">
            <div className="gh-kicker">
              {next ? "Next opponent · " + next.label : "Season schedule"}
            </div>
            {next ? (
              <>
                <h2>
                  {next.home ? "vs" : "at"}{" "}
                  <SchoolName
                    auto={next.autopilot}
                    name={next.opponent}
                    rank={next.stats?.rank}
                    player={next.kind !== "CPU"}
                    size={32}
                  />
                </h2>
                <p>
                  {[
                    next.home ? "Home" : "Away",
                    next.kind,
                    next.stats?.record,
                    next.stats?.conference,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {next.stats && (
                  <table aria-label="Matchup ratings">
                    <thead>
                      <tr>
                        <th>Ratings</th>
                        <th>OVR</th>
                        <th>OFF</th>
                        <th>DEF</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[team, next.stats].map((t, i) => (
                        <tr key={i}>
                          <th scope="row">{i ? next.opponent : team.name}</th>
                          {(["overall", "offense", "defense"] as const).map(
                            (key) => (
                              <td
                                key={key}
                                className={
                                  t[key] > (i ? team : next.stats!)[key]
                                    ? "td-best"
                                    : ""
                                }
                              >
                                {t[key]}
                              </td>
                            ),
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {next.related && (
                  <button
                    className="td-text"
                    onClick={() => choose(next.opponent)}
                  >
                    View {next.opponent} →
                  </button>
                )}
              </>
            ) : (
              <p>No upcoming game listed.</p>
            )}
            {d.week !== null && !current && (
              <p className="td-note">No confirmed game for Week {d.week}.</p>
            )}
            {current?.played && (
              <p className="td-note">
                {current.label} ·{" "}
                <SchoolName
                  auto={current.autopilot}
                  name={current.opponent}
                  player={current.kind !== "CPU"}
                />{" "}
                · {score(current)}
              </p>
            )}
          </section>
          <Schedule
            key={d.season + team.name}
            team={team}
            season={d.season}
            choose={choose}
          />
        </div>
        {board && board.season === d.season && board.version === d.version ? (
          <Watchlist
            key={d.season + team.name}
            team={team.name}
            board={board}
          />
        ) : (
          <section id="recruits">
            <h2>Recruiting</h2>
            <p>
              {recruiting.busy
                ? "Loading recruiting board…"
                : recruiting.error ||
                  "Refresh to load matching team and recruiting snapshots."}
            </p>
            {!recruiting.busy && (
              <button
                className="td-text"
                onClick={() => {
                  refresh();
                  recruiting.refresh();
                }}
              >
                Refresh data
              </button>
            )}
          </section>
        )}
      </div>
    </>
  );
}
type Game = School["games"][number];
function score(g: Game) {
  return g.score ? (
    <>
      <span className={g.score.won ? "gw-good" : "td-loss"}>
        {g.score.won ? "W" : "L"}
      </span>{" "}
      <Scores
        final={g.score.us + "–" + g.score.them}
        first={!g.ownCpu}
        second={g.kind !== "CPU"}
      />
    </>
  ) : g.played ? (
    "Check score"
  ) : (
    g.kind
  );
}
function Schedule({
  team,
  season,
  choose,
}: {
  team: School;
  season: number;
  choose: (s: string) => void;
}) {
  const [pvp, setPvp] = useState(false);
  const games = team.games.filter((g) => !pvp || g.kind === "PvP");
  return (
    <section className="td-schedule" id="schedule">
      <div className="gh-row">
        <h2>{season} schedule</h2>
        <button
          className="td-pill"
          aria-pressed={pvp}
          onClick={() => setPvp(!pvp)}
        >
          PvP only
        </button>
      </div>
      <ScheduleKey />
      {team.skipped > 0 && (
        <p className="gw-warning">Unverified games omitted · {team.skipped}</p>
      )}
      {!games.length && <p>No matching games.</p>}
      {games.map((g) => (
        <div
          className={"td-game" + (g.id === team.nextId ? " td-next" : "")}
          key={g.id}
        >
          <small>{g.label}</small>
          <div className="td-opponent">
            <span>{g.home ? "vs" : "at"}</span>
            {g.related ? (
              <button onClick={() => choose(g.opponent)}>
                <SchoolName
                  auto={g.autopilot}
                  name={g.opponent}
                  player={g.kind !== "CPU"}
                />
              </button>
            ) : (
              <SchoolName
                auto={g.autopilot}
                name={g.opponent}
                player={g.kind !== "CPU"}
              />
            )}
          </div>
          <b>
            {g.id === team.nextId && <small>Next</small>}
            {score(g)}
          </b>
        </div>
      ))}
    </section>
  );
}
