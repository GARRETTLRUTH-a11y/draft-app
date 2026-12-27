"use client";
import { advancePolicy } from "@/lib/advancePolicy";
import { cpuAt } from "@/lib/autopilot";
import { SchoolName } from "@/components/School";
import Link from "next/link";
import { ExtensionButton } from "./ExtensionButton";

import {
  formatWeekLabel,
  formatAdvanceWindow,
  type SeasonPlayer,
  type SeasonData,
} from "@/lib/season";
import { readyLabel } from "./RtaBoard";
import type { MemberWeek } from "@/lib/memberWeek";

type Props = {
  room: SeasonData;
  feed?: MemberWeek;
  count: number;
  player?: SeasonPlayer;
  busy: boolean;
  countdown: string;
  discord: string | null;
  ready: boolean;
  mark: () => void;
  leave: () => void;
  unlink: () => void;
  refresh: () => void;
};
export function RtaPanel({
  room,
  feed,
  count,
  player,
  busy,
  countdown,
  discord,
  ready,
  mark,
  leave,
  unlink,
  refresh,
}: Props) {
  const total = room.players.filter(
    (p) => !cpuAt(room, p.team, room.currentWeek),
  ).length;
  const source = player && readyLabel(room, player, feed);
  const week = room.periodLabel?.trim() || formatWeekLabel(room.currentWeek);
  return (
    <>
      <section className="pl-ready">
        <div className="pl-list-head">
          <div className="gh-kicker">
            <i />
            {room.seasonYear} · {week}
          </div>
          <button type="button" disabled={busy} onClick={refresh}>
            Refresh
          </button>
        </div>
        <h1>Ready to advance</h1>
        <p>
          Next advance ·{" "}
          {room.advanceWindow
            ? formatAdvanceWindow(room.advanceWindow)
            : "Time to be announced"}
        </p>
        <p>{advancePolicy}</p>
        {countdown && <strong>{countdown}</strong>}
        <div className="pl-metric">
          <b>
            {count} of {total} ready
          </b>
          <span>{feed ? "RTA + game" : "RTA only"}</span>
        </div>
        <progress max={total || 1} value={count} aria-label="Coaches ready" />
        {cpuAt(room, player?.team, room.currentWeek) ? (
          <p>{player?.team} · CPU* · No check-in needed.</p>
        ) : player ? (
          <>
            <div className="pl-mine">
              <div>
                <small>{source ? "✓ Ready · " + source : "Your status"}</small>
                <h2>
                  {player.team ? (
                    <SchoolName name={player.team} size={32} />
                  ) : (
                    player.name
                  )}
                </h2>
                <p>
                  {ready
                    ? "You’re checked in for " + week + "."
                    : source
                      ? "Your in-game check-in counts. You’re all set."
                      : "Check in once you’ve finished your game and recruiting."}
                </p>
              </div>
              {source ? (
                <Link className="pl-go" href="/#picks">
                  View betting lines
                </Link>
              ) : (
                <button
                  className="pl-go"
                  type="button"
                  disabled={busy}
                  onClick={mark}
                >
                  {busy ? "Saving…" : "Mark ready to advance"}
                </button>
              )}
            </div>
            <p>
              In Genesis Discord, use <b>/rta</b> to check in with your linked
              team.
            </p>
            <ExtensionButton
              key={room.seasonYear + "-" + room.currentWeek + "-" + player.id}
              room={room}
              player={player}
              refresh={refresh}
              busy={busy}
              allow={!source}
            />
            <details>
              <summary>Team &amp; Discord settings</summary>
              <p>
                {player.name} ·{" "}
                {discord
                  ? "Linked to @" + discord
                  : "Run /link in Genesis Discord to connect your account."}
              </p>
              <div className="pl-settings">
                {discord && (
                  <button type="button" disabled={busy} onClick={unlink}>
                    Unlink Discord
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Leave " +
                          (player.team || player.name) +
                          "? Your spot will be available for someone else to claim.",
                      )
                    )
                      leave();
                  }}
                >
                  Leave team
                </button>
              </div>
            </details>
          </>
        ) : (
          <p>Choose your unclaimed team below to check in.</p>
        )}
      </section>
    </>
  );
}
