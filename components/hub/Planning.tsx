"use client";
import { useState } from "react";
import { RecruitStars } from "@/components/RecruitStars";
import { useCommissionerFeed } from "./useCommissionerFeed";
import { useTargets } from "./useTargets";
import { depth, concern } from "@/lib/scouting";
import type { Insights } from "@/lib/readInsights";
import type { Programs } from "@/lib/programs";
import "./planning.css";
type School = Programs["schools"][number];
const signed = (n: number) => (n > 0 ? "+" : "") + n;
type Tab = "Depth chart" | "Player tracker" | "Recruiting intel";
export function Planning({
  school,
  all,
  tab,
  season,
  version,
  mine,
}: {
  school: School;
  all: School[];
  tab: Tab;
  season: number;
  version: number;
  mine: boolean;
}) {
  if (!mine)
    return tab === "Depth chart" ? (
      <Chart school={school} all={all} />
    ) : (
      <p>Switch to your own program to see your private tracker and targets.</p>
    );
  return <Personal {...{ school, all, tab, season, version }} />;
}
function Personal({
  school,
  all,
  tab,
  season,
  version,
}: {
  school: School;
  all: School[];
  tab: Tab;
  season: number;
  version: number;
}) {
  const { result, error, busy, refresh } = useCommissionerFeed<Insights>(
    "/api/genesis/insights",
  );
  const data =
    result?.school === school.name &&
    result.season === season &&
    result.version === version
      ? result
      : undefined;
  return (
    <>
      {!data && (
        <p role="status">
          {busy
            ? "Loading your program…"
            : error ||
              "Roster updated. Refresh Programs to compare matching snapshots."}{" "}
          {!busy && (
            <button
              onClick={() => (result ? window.location.reload() : refresh())}
            >
              Refresh
            </button>
          )}
        </p>
      )}
      {tab === "Depth chart" ? (
        <Chart school={school} all={all} data={data} />
      ) : (
        data &&
        (tab === "Player tracker" ? (
          <Tracker school={school} data={data} />
        ) : (
          <Intel data={data} school={school} all={all} />
        ))
      )}
    </>
  );
}
function Chart({
  school,
  all,
  data,
}: {
  school: School;
  all: School[];
  data?: Insights;
}) {
  const [project, set] = useState(false);
  const young = school.players
    .filter((p) => p.year === "FR" || p.year === "SO")
    .sort((a, b) => b.overall - a.overall)
    .slice(0, 6);
  const commits = data?.prospects.filter((r) => r.ours) || [];
  const units = depth(school, all, commits);
  return (
    <section className="plan">
      <h2>Projected depth chart</h2>
      <p>
        Ordered by OVR. This projection uses typical starter counts and excludes
        current redshirts from this season. Next season drops seniors, brings
        back redshirts and counts commitments separately. Transfers and early
        exits may change it.
      </p>
      <div className="plan-buttons">
        {["This season", "Next season"].map((x, i) => (
          <button
            key={x}
            aria-pressed={project === !!i}
            onClick={() => set(!!i)}
          >
            {x}
          </button>
        ))}
      </div>
      <div className="plan-strip">
        <div>
          <strong>{units.reduce((n, u) => n + u.leaving, 0)}</strong>Senior
          starters
        </div>
        <div>
          <strong>{school.players.filter((p) => p.redshirt).length}</strong>
          Redshirting
        </div>
        <div>
          <strong>{data?.asOf ? commits.length : "—"}</strong>Incoming
        </div>
      </div>
      <p>
        Priority needs ·{" "}
        {units
          .filter((u) => u.need)
          .map((u) => u.pos + " +" + u.need)
          .join(" · ") || "No projected gaps"}{" "}
        · Goal of one backup per position except specialists.{" "}
        {data?.asOf ? "Includes commits." : "Roster only."}
      </p>
      <details>
        <summary>Top returning underclassmen</summary>
        {young.map((p) => (
          <p key={p.id}>
            {p.pos} · <b>{p.name}</b> · {p.overall} OVR · {p.year}
            {p.redshirt ? " · Redshirt" : ""}
          </p>
        ))}
      </details>
      <div className="plan-grid">
        {units.map((u) => {
          const rows = project ? u.returners : u.current;
          return (
            <details key={u.pos}>
              <summary>
                <b>
                  {u.pos} · {rows.length} deep
                </b>
                <small>
                  {!project && u.rank
                    ? "#" + u.rank + " of " + u.count + " by starter OVR"
                    : u.leaving + " senior starters"}
                  {u.incoming ? " · " + u.incoming + " incoming" : ""}
                </small>
                <strong>
                  {rows[0]?.name || "Vacant"} {rows[0]?.overall}
                </strong>
                {u.need > 0 && <em>Need {u.need}</em>}
              </summary>
              {rows.map((p, i) => (
                <a
                  key={p.id}
                  href={
                    "/programs?school=" +
                    encodeURIComponent(school.name) +
                    "&player=" +
                    p.id
                  }
                >
                  {i + 1}. {p.name} · {p.year}
                  {p.redshirt ? " · RS" : ""} <b>{p.overall}</b>
                </a>
              ))}
              {commits
                .filter((c) => c.pos === u.pos)
                .map((c) => (
                  <p key={c.id}>
                    <RecruitStars stars={c.stars} /> {c.name} · {c.stage}
                  </p>
                ))}
            </details>
          );
        })}
      </div>
    </section>
  );
}
function Tracker({ school, data }: { school: School; data: Insights }) {
  const [pid, pick] = useState(0),
    [text, search] = useState("");
  const players = school.players
    .filter((p) =>
      (p.pos + " " + p.name).toLowerCase().includes(text.toLowerCase()),
    )
    .sort((a, b) => (b.gain ?? -100) - (a.gain ?? -100));
  const p = players.find((x) => x.id === pid) || players[0];
  const a = p && data.athletes.find((x) => x.id === p.id && x.name === p.name);
  return (
    <section className="plan">
      <h2>Player development</h2>
      <p>
        Season progression · largest OVR gains first. Search by name or
        position.
      </p>
      <div className="plan-buttons">
        <input
          type="search"
          placeholder="Name or position"
          aria-label="Find athlete"
          value={text}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Athlete"
          value={p?.id || ""}
          onChange={(e) => pick(Number(e.target.value))}
        >
          {players.map((x) => (
            <option key={x.id} value={x.id}>
              {x.pos} · {x.name} · {x.overall}{" "}
              {x.gain != null ? "(" + signed(x.gain) + ")" : ""}
            </option>
          ))}
        </select>
      </div>
      {!p ? (
        <p>No players match.</p>
      ) : (
        <>
          <div className="plan-strip">
            <div>
              <strong>{p.overall}</strong>Current OVR
            </div>
            <div>
              <strong>{p.gain != null ? signed(p.gain) : "—"}</strong>Season
              gain
            </div>
            <div>
              <strong>{a?.points ?? "—"}</strong>Skill points
            </div>
          </div>
          <h3>
            #{p.number} {p.name}
          </h3>
          <p>
            {[
              p.pos,
              p.year,
              p.archetype,
              p.redshirt
                ? "Redshirting"
                : a?.redshirt === "PR"
                  ? "Prior redshirt"
                  : "",
              a?.trait && a.trait + " development",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {a ? (
            <>
              <div className="plan-grid">
                <article>
                  <b>Growth by skill group</b>
                  {a.groups.map((g) => (
                    <div className="plan-skill" key={g.name}>
                      <small>
                        {g.name} · {g.level}/{g.cap} · {g.buyable} tiers
                        available
                      </small>
                      <meter min="0" max={g.max || 20} value={g.level} />
                    </div>
                  ))}
                  {!a.groups.length && <p>No skill caps reported yet.</p>}
                </article>
                <article>
                  <b>Abilities</b>
                  <p>
                    {a.abilities
                      .map((x) => x.name + " T" + x.tier)
                      .join(" · ") || "None reported"}
                  </p>
                  <b>Top attributes</b>
                  {a.ratings.slice(0, 6).map(([key, v]) => (
                    <p key={key}>
                      {key
                        .replace(/([A-Z])/g, " $1")
                        .replace(/^./, (c) => c.toUpperCase())}{" "}
                      <b>{v}</b>
                    </p>
                  ))}
                </article>
              </div>
              <h3>Progression timeline</h3>
              {!a.history.length && <p>No period history available yet.</p>}
              {[...a.history].reverse().map((x, i) => (
                <article key={i}>
                  <b>
                    {x.label} · {x.ovr} OVR
                  </b>{" "}
                  {x.points ? signed(x.points) + " skill points" : ""}
                  <small>
                    {Object.entries(x.levels || {})
                      .map(([k, v]) => k + " " + signed(v))
                      .join(" · ")}
                  </small>
                </article>
              ))}
              <details>
                <summary>All attributes</summary>
                {a.ratings.map(([k, v]) => (
                  <p key={k}>
                    {k} · {v}
                  </p>
                ))}
              </details>
            </>
          ) : (
            <p>Waiting for a matching skill snapshot.</p>
          )}
          <a
            href={
              "/programs?school=" +
              encodeURIComponent(school.name) +
              "&player=" +
              p.id
            }
          >
            Career statistics →
          </a>
        </>
      )}
    </section>
  );
}
function Intel({
  data: d,
  school,
  all,
}: {
  data: Insights;
  school: School;
  all: School[];
}) {
  const { saved, toggle, writing, failed } = useTargets(d.school, d.season);
  const [tab, set] = useState("All targets"),
    [text, search] = useState(""),
    [limit, more] = useState(30);
  const lost = d.prospects.filter(
    (r) => saved.has(r.id) && r.school && !r.ours,
  );
  const commits = d.prospects.filter((r) => r.ours),
    needs = depth(school, all, commits)
      .filter((u) => u.need > 0 || (u.leaving > 0 && u.incoming < u.leaving))
      .map((u) => u.pos);
  const options = d.prospects
    .filter((r) => {
      if (tab === "Saved") return saved.has(r.id);
      if (!r.target) return false;
      return (
        tab === "All targets" ||
        (tab === "Portal"
          ? r.portal
          : tab === "Grade risks"
            ? concern(r.grade)
            : needs.includes(r.pos))
      );
    })
    .filter((r) =>
      (r.name + " " + r.pos + " " + r.archetype + " " + r.deal)
        .toLowerCase()
        .includes(text.toLowerCase()),
    );
  return (
    <section className="plan">
      <h2>Recruiting intelligence</h2>
      <p>
        {d.asOf || "Waiting on recruiting data"} · Priority positions ·{" "}
        {needs.join(", ") || "None flagged"}
      </p>
      {failed && (
        <p role="alert">Watchlist did not sync. Refresh before retrying.</p>
      )}
      {lost.length > 0 && (
        <article>
          <em>Watchlist update</em>
          {lost.map((r) => (
            <p key={r.id}>
              {r.name} chose {r.school}
            </p>
          ))}
        </article>
      )}
      <div className="plan-buttons">
        {["Needs", "Grade risks", "Portal", "Saved", "All targets"].map((s) => (
          <button key={s} aria-pressed={tab === s} onClick={() => set(s)}>
            {s}
          </button>
        ))}
        <input
          aria-label="Filter targets"
          type="search"
          placeholder="Position, recruit or dealbreaker"
          value={text}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <p>
        {options.length} matches · Grade risks flag a decline or B− and below on
        a dealbreaker. Rival grades appear beside schools when available.
        Recruit cutoffs are unknown.
      </p>
      <div className="plan-grid">
        {options.slice(0, limit).map((r) => (
          <article key={r.id}>
            <button
              className="plan-star"
              aria-label={"Watch " + r.name}
              aria-pressed={saved.has(r.id)}
              onClick={() => toggle(r.id)}
              disabled={writing}
            >
              {saved.has(r.id) ? "★" : "☆"}
            </button>
            <RecruitStars stars={r.stars} /> {r.pos} · #{r.rank || "—"}
            <h3>{r.name}</h3>
            <small>
              {r.stage} · {r.archetype}
              {r.origin ? " · From " + r.origin : ""}
            </small>
            {r.deal && (
              <p>
                {concern(r.grade) && <em>Check grade </em>}
                {r.deal} ·{" "}
                {r.grade?.previous && r.grade.previous !== r.grade.letter
                  ? r.grade.previous + " → "
                  : ""}
                {r.grade?.letter || "Grade unavailable"}
              </p>
            )}
            <small>{r.grade?.detail}</small>
            <p>
              {r.school
                ? "Chose " + r.school
                : r.top
                    .map((n) => {
                      const letter = r.rivals.find((x) => x.name === n)?.letter;
                      return n + (letter ? " " + letter : "");
                    })
                    .join(" · ")}
            </p>
          </article>
        ))}
      </div>
      {options.length > limit && (
        <div className="plan-buttons">
          <button onClick={() => more(limit + 30)}>
            Show more · {options.length - limit} remaining
          </button>
        </div>
      )}
      <details>
        <summary>
          School, playing style &amp; pro potential grades ({d.grades.length})
        </summary>
        {d.grades.map((g, i) => (
          <p key={i}>
            {g.name} ·{" "}
            {g.previous && g.previous !== g.letter ? g.previous + " → " : ""}
            <b>{g.letter}</b> · #{g.rank} {g.detail}
          </p>
        ))}
      </details>
      <a href={"/teams?school=" + encodeURIComponent(d.school)}>
        Open full recruiting board →
      </a>
    </section>
  );
}
