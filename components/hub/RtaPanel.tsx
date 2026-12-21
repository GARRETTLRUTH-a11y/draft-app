"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  formatWeekLabel,
  formatAdvanceWindow,
  formatReminderDate,
  type SeasonPlayer,
  type SeasonData,
  type ExtensionRequest,
} from "@/lib/season";
import type { MemberWeek } from "@/lib/memberWeek";

type Props = {
  room: SeasonData;
  id: string;
  version: string;
  player?: SeasonPlayer;
  busy: boolean;
  countdown: string;
  discord: string | null;
  ready: boolean;
  extension?: ExtensionRequest;
  date: string;
  setDate: (s: string) => void;
  reason: string;
  setReason: (s: string) => void;
  request: () => void;
  mark: () => void;
  leave: () => void;
  unlink: () => void;
  refresh: () => void;
};
export function RtaPanel({
  room,
  id,
  version,
  player,
  busy,
  countdown,
  discord,
  ready,
  extension,
  date,
  setDate,
  reason,
  setReason,
  request,
  mark,
  leave,
  unlink,
  refresh,
}: Props) {
  const [feed, setFeed] = useState<MemberWeek>();
  const form = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    let active = true;
    async function load() {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session || !active) return;
      const resp = await fetch("/api/genesis/home?weekly=1", {
        headers: { Authorization: "Bearer " + session.access_token },
        cache: "no-store",
      });
      if (!resp.ok) return;
      const result = await resp.json();
      if (
        active &&
        result.id === id &&
        result.updatedAt === version &&
        result.week?.year === room.seasonYear &&
        result.week?.stage === room.currentWeek
      )
        setFeed(result.week);
    }
    void load().catch(() => {
      /* Manual check-in remains available. */
    });
    return () => {
      active = false;
    };
  }, [id, version, room.currentWeek, room.seasonYear]);
  useEffect(() => {
    function reveal() {
      if (location.hash === "#extension" && form.current) {
        form.current.open = true;
        form.current.querySelector("input")?.focus({ preventScroll: true });
        form.current.scrollIntoView({ block: "center" });
      }
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [player?.id]);
  const count =
    feed?.ready ?? room.readyPlayerIdsByWeek[room.currentWeek]?.length ?? 0;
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
        {countdown && <strong>{countdown}</strong>}
        <div className="pl-metric">
          <b>
            {count} of {room.players.length} ready
          </b>
          <span>{feed ? "RTA + game" : "RTA only"}</span>
        </div>
        <progress
          max={room.players.length || 1}
          value={count}
          aria-label="Coaches ready"
        />
        {player ? (
          <>
            <div className="pl-mine">
              <div>
                <small>Your status</small>
                <h2>{player.team || player.name}</h2>
                <p>
                  {ready
                    ? "You’re checked in for " + week + "."
                    : feed?.readyInGame
                      ? "Ready in game. A separate RTA check-in is optional."
                      : "Check in once you’ve finished your game and recruiting."}
                </p>
              </div>
              {ready ? (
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
            {!ready &&
              (extension ? (
                <p className="pl-extension-status">
                  {extension.status === "pending"
                    ? "Extension requested through " +
                      formatReminderDate(extension.requestedUntilDate)
                    : "Extension granted" +
                      (extension.grantedUntil
                        ? " until " +
                          new Date(extension.grantedUntil).toLocaleString()
                        : "")}
                </p>
              ) : (
                <details ref={form} id="extension">
                  <summary>Request an extension</summary>
                  <div className="pl-request">
                    <label>
                      Need until
                      <input
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                      />
                    </label>
                    <label>
                      Reason (optional)
                      <input
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Traveling this week"
                      />
                    </label>
                    <button
                      type="button"
                      className="pl-go"
                      disabled={busy || !date}
                      onClick={request}
                    >
                      Send request
                    </button>
                  </div>
                </details>
              ))}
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
