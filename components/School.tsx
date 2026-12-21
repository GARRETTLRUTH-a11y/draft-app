"use client";
import Image from "next/image";
import { useState } from "react";
import { schoolLogoId } from "@/lib/schoolLogos";
import type { Fixture } from "@/lib/weeklyPreview";

function Mark({ id, size }: { id: number; size: number }) {
  const [attempt, retry] = useState(0);
  if (attempt > 1) return null;
  return (
    <Image
      className="gd-logo"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      src={
        "https://a.espncdn.com/i/teamlogos/ncaa/" +
        (attempt === 0 ? "500-dark/" : "500/") +
        id +
        ".png"
      }
      onError={() => retry(attempt + 1)}
    />
  );
}
export function TeamLogo({ name, size = 24 }: { name: string; size?: number }) {
  const id = schoolLogoId(name);
  return id ? <Mark key={id} id={id} size={size} /> : null;
}
export function SchoolName({
  name,
  auto,
  player,
  rank,
  size,
  board = false,
}: {
  name: string;
  auto?: boolean;
  player?: boolean;
  rank?: number | null;
  size?: number;
  board?: boolean;
}) {
  return (
    <span
      className={board ? "gh-team gd-school" : "gd-school"}
      data-side={role(player)}
    >
      <TeamLogo name={name} size={size ?? (board ? 36 : 24)} />
      <span className="gd-label">
        {rank ? "#" + rank + " " : ""}
        {name}
        {auto ? " CPU*" : ""}
      </span>
    </span>
  );
}
function role(player?: boolean) {
  return player === undefined ? undefined : player ? "player" : "cpu";
}
export function Score({
  value,
  player,
}: {
  value: number | string;
  player: boolean;
}) {
  return (
    <span className="gd-number" data-side={role(player)}>
      {value}
    </span>
  );
}
export function Scores({
  final,
  first = true,
  second = true,
}: {
  final: string;
  first?: boolean;
  second?: boolean;
}) {
  const parts = /^(\d+)\s*[–-]\s*(\d+)$/.exec(final);
  return parts ? (
    <span className="gd-score">
      <Score player={first} value={parts[1]} />
      <span className="gd-dash">–</span>
      <Score player={second} value={parts[2]} />
    </span>
  ) : (
    <>{final}</>
  );
}
export function Matchup({
  away,
  home,
  override,
  awayPlayer = true,
  homePlayer = true,
  separator = "at",
}: {
  away: string;
  home: string;
  override?: "away" | "home";
  awayPlayer?: boolean;
  homePlayer?: boolean;
  separator?: string;
}) {
  return (
    <>
      <SchoolName auto={override === "away"} name={away} player={awayPlayer} />{" "}
      {separator}{" "}
      <SchoolName auto={override === "home"} name={home} player={homePlayer} />
    </>
  );
}
export function ScheduleKey() {
  return (
    <div className="gd-key">
      <span>Player team</span>
      <span>CPU</span>
    </div>
  );
}
export function FixtureNames({ game: g }: { game: Fixture }) {
  return (
    <Matchup
      override={g.override ? g.cpu : undefined}
      away={g.away}
      home={g.home}
      awayPlayer={g.cpu !== "away"}
      homePlayer={g.cpu !== "home"}
    />
  );
}
export function FixtureScore({ game: g }: { game: Fixture }) {
  return g.final ? (
    <Scores
      final={g.final}
      first={g.cpu !== "away"}
      second={g.cpu !== "home"}
    />
  ) : null;
}
