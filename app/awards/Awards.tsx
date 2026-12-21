"use client";
import { RecruitingText } from "@/components/RecruitStars";
import { SchoolName } from "@/components/School";
import Link from "next/link";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import type { Division, WeeklyAwards } from "@/lib/weeklyAwards";
import type { Performance } from "@/lib/playerAwards";

export function Awards({ week }: { week?: number }) {
  const {
    result: d,
    login,
    error,
    busy,
    refresh,
  } = useCommissionerFeed<WeeklyAwards>(
    week === undefined
      ? "/api/genesis/awards"
      : `/api/genesis/awards?week=${week}`,
  );
  if (!d)
    return (
      <section className="gw-setup">
        <div className="gh-kicker">
          <i /> Genesis Dynasty
        </div>
        <h1>
          Weekly <em>awards</em>
        </h1>
        {login ? (
          <Link
            className="gh-btn"
            href={{
              pathname: "/login",
              query: { redirect: "/awards" + location.search },
            }}
          >
            League sign-in →
          </Link>
        ) : error ? (
          <>
            <p role="alert">{error}</p>
            <button className="gh-btn" onClick={refresh}>
              Try again
            </button>{" "}
            <Link href="/awards">Latest awards →</Link>
          </>
        ) : (
          <p role="status">Checking final scores and player stats…</p>
        )}
      </section>
    );
  const current = d.week === d.current;
  const provisional =
    current ||
    !d.fresh ||
    [d.pvp, d.cpu].some((t) => t.games !== t.covered || t.review || t.waiting);
  return (
    <>
      <div className="wa-line">
        <div className="gh-kicker">
          <i />
          {d.season} · Genesis Dynasty
        </div>
        <div className="wa-tools">
          <select
            aria-label="Award week"
            value={d.week}
            onChange={(e) => location.assign("/awards?week=" + e.target.value)}
          >
            {Array.from({ length: d.current + 1 }, (_, i) => d.current - i).map(
              (w) => (
                <option key={w} value={w}>
                  Week {w}
                  {w === d.current ? " · Current" : ""}
                </option>
              ),
            )}
          </select>
          <button
            disabled={busy}
            onClick={refresh}
            aria-label="Refresh weekly awards"
          >
            {busy ? "Syncing…" : "Refresh ↻"}
          </button>
        </div>
      </div>
      <header className="wa-hero">
        <span>
          Week {d.week} &nbsp; / &nbsp;{" "}
          {current
            ? "In progress"
            : provisional
              ? "Provisional"
              : "Final results"}
        </span>
        <h1>
          Players of
          <br />
          the <em>week</em>
        </h1>
        <p>
          {current
            ? "Leaders update with each confirmed final."
            : "Individual honors from the week’s game stats."}
        </p>
      </header>
      {!d.fresh && (
        <p className="gw-warning">
          Showing the last available scores. Waiting for a fresh Dynasty sync.
        </p>
      )}
      <Group title="PvP" division={d.pvp} current={current} />
      <Group title="Player vs. CPU" division={d.cpu} current={current} />
      <details className="wa-rules">
        <summary>How scoring works</summary>
        <p>
          Genesis scores each performance from a final box score. Both coaches’
          teams qualify in PvP. Against the CPU, only the human coach’s team
          qualifies. Exact ties share the award.
        </p>
        <p>
          <b>Offense</b> earns 1 point per 25 passing yards, 4 per passing TD, 1
          per 10 rushing or receiving yards, 6 per rushing or receiving TD and
          0.5 per catch. Each interception thrown or rushing fumble costs 2.
        </p>
        <p>
          <b>Defense</b> earns 1 per tackle, 1 extra per tackle for loss, 3 per
          sack, 5 per interception, 1 per pass deflection, 3 per forced fumble
          or recovery, 2 per safety or blocked kick and 6 per defensive TD.
          Fractional stats count.
        </p>
      </details>
      <section>
        <h2>League awards</h2>
        <div className="wa-honors">
          {d.extras.map((a) => (
            <article key={a.title}>
              <span>{a.title}</span>
              <h3>{a.name}</h3>
              <p>
                <RecruitingText text={a.detail} />
              </p>
            </article>
          ))}
        </div>
        {!d.extras.length && (
          <p>No qualifying results or recruiting moves yet.</p>
        )}
        <details className="wa-rules">
          <summary>Which results qualify?</summary>
          <p>
            Dominant wins use margin of victory. Upsets reward a win over the
            highest-ranked opponent at kickoff by a lower-ranked or unranked
            team. Closest PvP uses the smallest winning margin. Bad beat tracks
            the smallest nonzero miss against a settled PvP spread.
          </p>
          <p>
            Recruiter of the Week goes to the school with the most total stars
            gained from commitments, flips and signings recorded that week. Each
            recruit counts once per week. The highest-rated addition breaks a
            tie.
          </p>
        </details>
      </section>
      <div className="wa-foot">
        <Link href={"/recruiting?week=" + d.week + "#updates"}>
          Week {d.week} commitments →
        </Link>
        <Link href="/history#rivalries">Rivalry tracker →</Link>
        <Link href="/stats">Season leaders →</Link>
      </div>
      {d.syncedAt && (
        <p className="wa-sync">
          Dynasty sync · {new Date(d.syncedAt).toLocaleString()}
        </p>
      )}
    </>
  );
}
function Group({
  title,
  division: d,
  current,
}: {
  title: string;
  division: Division;
  current: boolean;
}) {
  const pending = d.games - d.covered;
  return (
    <section className="wa-group">
      <div className="wa-line">
        <h2>{title}</h2>
        <small>
          {d.covered} of {d.games} final box scores
          {d.waiting ? " · " + d.waiting + " awaiting finals" : ""}
        </small>
      </div>
      {!!d.voided && (
        <p>
          {d.voided} voided {d.voided === 1 ? "matchup" : "matchups"} excluded.
        </p>
      )}
      {(pending > 0 || d.review > 0) && (
        <p className="gw-warning">
          Provisional ·{" "}
          {[
            pending
              ? pending + " missing box " + (pending === 1 ? "score" : "scores")
              : "",
            d.review
              ? d.review +
                " " +
                (d.review === 1 ? "game" : "games") +
                " under review"
              : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      <div className="wa-pair">
        {(["offense", "defense"] as const).map((unit) => (
          <article className="wa-card" key={unit}>
            <span>
              {unit}
              {d[unit].length > 1 ? " · Shared" : ""}
            </span>
            {d[unit].map((p, i) => (
              <Player key={i} player={p} />
            ))}
            {!d[unit].length && (
              <p>
                {pending
                  ? "Waiting for player stats"
                  : d.review
                    ? "Waiting for verified results"
                    : d.waiting
                      ? "Awaiting a final"
                      : current && !d.games
                        ? "No eligible finals yet"
                        : "No qualifying performance"}
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
function Player({ player: p }: { player: Performance }) {
  return (
    <div className="wa-player">
      <div className="wa-line">
        <h3>{p.name}</h3>
        <b>
          {p.points} <small>pts</small>
        </b>
      </div>
      <Link href={"/teams?school=" + encodeURIComponent(p.school)}>
        {p.position && p.position + " · "}
        <SchoolName name={p.school} /> →
      </Link>
      <p>{p.line}</p>
      <small>
        {p.score} vs. {p.opponent}
      </small>
    </div>
  );
}
