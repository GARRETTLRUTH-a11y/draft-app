"use client";
import { BrowserHelp, HomeScreenSteps } from "@/components/BrowserGuide";
import { useEffect, useState } from "react";
import { TeamLogo } from "@/components/School";
import { featuredStreams } from "@/lib/broadcast";
import type { SeasonData } from "@/lib/season";
import { discordThread } from "@/lib/playerWeek";
import { teamColor } from "@/lib/cfbTeams";
import "./genesisApp.css";
export function Splash() {
  return (
    <main className="gs-splash" role="status">
      <div>
        <div className="gs-mark" aria-label="Genesis Dynasty" role="img" />
        <div className="gs-line" />
        <p>Loading your league</p>
      </div>
    </main>
  );
}
export function Install() {
  useEffect(() => {
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker.register("/genesis-sw.js").catch(() => {});
  }, []);
  return (
    <>
      <details className="gs-install">
        <summary>Add Genesis To Home Screen</summary>
        <HomeScreenSteps />
      </details>
      <BrowserHelp />
    </>
  );
}
export function Broadcasts({
  room,
  guild,
}: {
  room: SeasonData;
  guild?: string;
}) {
  const [clock, set] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  const live = featuredStreams(room, clock);
  if (!live.length) return null;
  return (
    <section className="gs-live" aria-label="Game Day Streams">
      {live.map(({ game: g, url, provider, at }) => {
        const thread = discordThread(guild, g.threadId);
        return (
          <article
            key={g.id}
            style={
              {
                "--away": teamColor(g.awayTeam) || "#393939",
                "--home": teamColor(g.homeTeam) || "#474747",
              } as React.CSSProperties
            }
          >
            <div className="gs-air">
              <b>Game Day</b>
              {provider} · Shared{" "}
              {new Date(at).toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
              })}
            </div>
            <div className="gs-versus">
              <div>
                <TeamLogo name={g.awayTeam} size={54} />
                {g.awayTeam}
              </div>
              <span>{g.neutral ? "vs" : "at"}</span>
              <div>
                <TeamLogo name={g.homeTeam} size={54} />
                {g.homeTeam}
              </div>
            </div>
            <div className="gs-watch">
              <a href={url} target="_blank" rel="noopener noreferrer">
                ▶︎ Watch stream
              </a>
              {thread && (
                <a href={thread} target="_blank" rel="noopener noreferrer">
                  Game Thread ↗
                </a>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
