"use client";
import type { TrophyCaseData } from "@/lib/legacy";
import { useCommissionerFeed } from "./useCommissionerFeed";
import { TeamLogo } from "@/components/School";
import { useId } from "react";

function Cup({ national }: { national: boolean }) {
  const id = useId();
  return (
    <svg viewBox="0 0 64 76" width="48" height="57" aria-hidden="true">
      <defs>
        <linearGradient id={id}>
          {(national
            ? ["#916321", "#f1be4d", "#fff1bd", "#bd8429", "#ffdf85"]
            : ["#7a8492", "#ccd3dd", "#fff", "#8e96a3", "#d5dce6"]
          ).map((color, i) => (
            <stop key={color} offset={i * 0.25} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <g fill={"url(#" + id + ")"}>
        {national ? (
          <>
            <path d="M31 2Q-10 29 28 52L30 62H17L12 40Q3 19 31 2M33 2Q74 29 36 52L34 62H47L52 40Q61 19 33 2" />
            <path d="M30 16h4v23h-4zM25 20h14v3H25zm0 6h14v3H25zm0 6h14v3H25z" />
          </>
        ) : (
          <>
            <path d="M14 10h36q0 32-15 35v8l8 7H21l8-7v-8Q14 42 14 10" />
            <path
              fill="none"
              stroke={"url(#" + id + ")"}
              strokeWidth="4"
              d="M16 15H5q0 19 17 20M48 15h11q0 19-17 20"
            />
            <path
              fill="#232631"
              d="M32 15l3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1Z"
            />
          </>
        )}
        <path d="M13 64h38l5 7H8Z" />
      </g>
    </svg>
  );
}
export function TrophyCase({
  name,
  school,
  season,
}: {
  name: string;
  school: string;
  season: number;
}) {
  const { result, busy, refresh } = useCommissionerFeed<TrophyCaseData>(
    "/api/genesis/legacy?view=case",
  );
  const data =
    result?.name === name && result.team === school && result.season === season
      ? result
      : null;
  return (
    <section aria-labelledby="pd-trophy-title" className="pd-trophy">
      <div className="pd-case-head">
        <div>
          <span className="pd-label">Coach {name} · Career</span>
          <h2 id="pd-trophy-title" tabIndex={-1}>
            Trophy case
          </h2>
        </div>
        <a href={"/coaches?school=" + encodeURIComponent(school)}>Résumé →</a>
      </div>
      {!data ? (
        <p role="status">
          {busy ? (
            "Checking career records…"
          ) : (
            <>
              Career records unavailable.{" "}
              <button onClick={refresh}>Retry</button>
            </>
          )}
        </p>
      ) : (
        <>
          <div className="pd-cups">
            {[true, false].map((national) => {
              const wins = data.titles.filter((t) => t.national === national);
              return (
                <div
                  key={String(national)}
                  className={wins.length ? "earned" : ""}
                >
                  <Cup national={national} />
                  <b>{wins.length || (data.partial ? "—" : 0)}</b>
                  <span>{national ? "National" : "Conference"}</span>
                </div>
              );
            })}
          </div>
          {data.partial && (
            <p>Showing confirmed titles from available seasons.</p>
          )}
          {data.titles.length > 0 ? (
            <details open={data.titles.length <= 3}>
              <summary>Championships · {data.titles.length}</summary>
              <ul>
                {data.titles.map((t) => (
                  <li key={t.id}>
                    <TeamLogo name={t.winner} size={30} />
                    <div>
                      <b>
                        {t.year} ·{" "}
                        {t.national ? "National" : t.conference || "Conference"}{" "}
                        champion
                      </b>
                      <small>
                        {t.winner}
                        {t.loser ? " vs. " + t.loser : ""}
                        {t.score ? " · " + t.score : ""}
                      </small>
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            !data.partial && <p>Your first confirmed title will appear here.</p>
          )}
          <dl className="pd-career">
            <div>
              <dt>Record</dt>
              <dd>
                {data.wins}–{data.losses}
              </dd>
            </div>
            <div>
              <dt>PvP</dt>
              <dd>
                {data.pvpWins}–{data.pvpLosses}
              </dd>
            </div>
            <div>
              <dt>Best streak</dt>
              <dd>{data.best} W</dd>
            </div>
          </dl>
        </>
      )}
      <a href="/legacy" className="pd-legacy">
        Coach legacy standings →
      </a>
    </section>
  );
}
