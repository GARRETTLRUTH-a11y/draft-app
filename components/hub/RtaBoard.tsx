"use client";
import { cpuAt } from "@/lib/autopilot";
import { SchoolName } from "@/components/School";
import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  formatWeekLabel,
  formatReminderDate,
  readyPlayerIdsForWeek,
  type SeasonData,
  type SeasonPlayer,
} from "@/lib/season";
import type { MemberWeek } from "@/lib/memberWeek";
import "./rta.css";

export function useRtaFeed(
  id: string | undefined,
  version: string | undefined,
  year: number | undefined,
  stage: number | undefined,
  reload: (id: string, expected: string) => Promise<void>,
) {
  const [state, setState] = useState<{ id: string; week: MemberWeek }>();
  useEffect(() => {
    if (!id || !version) return;
    let active = true,
      pending = false;
    async function load() {
      if (!active || pending || document.hidden || !id || !version) return;
      pending = true;
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session || !active) return;
        const response = await fetch("/api/genesis/home?weekly=1", {
          headers: { Authorization: "Bearer " + session.access_token },
          cache: "no-store",
          signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) throw Error();
        const result = await response.json();
        if (!active || result.id !== id) return;
        if (result.updatedAt !== version) {
          await reload(id, version);
          return;
        }
        setState(
          result.week?.year === year && result.week.stage === stage
            ? { id, week: result.week }
            : undefined,
        );
      } catch {
        if (active) setState(undefined);
      } finally {
        pending = false;
      }
    }
    void load();
    const timer = setInterval(load, 30000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("focus", load);
    };
  }, [id, version, year, stage, reload]);
  return state &&
    state.id === id &&
    state.week.year === year &&
    state.week.stage === stage
    ? state.week
    : undefined;
}

export function readyLabel(
  room: SeasonData,
  player: SeasonPlayer,
  feed?: MemberWeek,
) {
  const sources = new Set<string>();
  if (player.team && feed?.readyTeams?.includes(player.team))
    sources.add("In game");
  if (readyPlayerIdsForWeek(room, room.currentWeek).includes(player.id))
    sources.add(
      room.readySourcesByWeek?.[room.currentWeek]?.[player.id] || "RTA",
    );
  return [...sources].join(" · ");
}

type Controls = {
  cpu?: (p: SeasonPlayer, enable: boolean) => void;
  mark: (player: SeasonPlayer, ready: boolean) => void;
  flag: (player: SeasonPlayer, flag: "onVacation" | "noResponse24h") => void;
};
export function TeamReadiness({
  room,
  feed,
  mine,
  busy,
  controls,
  message,
}: {
  room: SeasonData;
  feed?: MemberWeek;
  mine?: number;
  busy: boolean;
  controls?: Controls;
  message?: string;
}) {
  const [filter, setFilter] = useState("All");
  const week = room.currentWeek;
  const manual = new Set(readyPlayerIdsForWeek(room, week));
  const teams = room.players
    .map((p) => {
      const cpu = cpuAt(room, p.team, week);
      const status = cpu ? "" : readyLabel(room, p, feed);
      const extension = room.extensionRequests.find(
        (r) => r.week === week && r.playerId === p.id,
      );
      const flags = [
        cpu ? "CPU* · Autopilot" : "",
        p.onVacation ? "Vacation" : "",
        p.noResponse24h ? "No response 24h+" : "",
        extension
          ? "Extension " +
            extension.status +
            (extension.status === "granted" && extension.grantedUntil
              ? " until " + new Date(extension.grantedUntil).toLocaleString()
              : extension.status === "pending"
                ? " to " + formatReminderDate(extension.requestedUntilDate)
                : "")
          : "",
      ].filter(Boolean);
      return { p, status, flags, cpu };
    })
    .sort((a, b) => (a.p.team || a.p.name).localeCompare(b.p.team || b.p.name));
  const tabs = {
    All: teams,
    Waiting: teams.filter(
      (t) => !t.cpu && !t.status && !t.p.onVacation && !t.p.noResponse24h,
    ),
    Ready: teams.filter((t) => t.status),
    Flagged: teams.filter((t) => t.flags.length),
  };
  const visible = tabs[filter as keyof typeof tabs];
  return (
    <section className="rt-board">
      <div className="rt-head">
        <h2>{controls ? "Manage check-ins" : "Team check-ins"}</h2>
        <strong>
          {tabs.Ready.length}/{teams.filter((t) => !t.cpu).length} ready
        </strong>
      </div>
      <p>
        {room.periodLabel?.trim() || formatWeekLabel(week)} ·{" "}
        {feed
          ? "Game synced " +
            new Date(feed.syncedAt).toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
            })
          : "Showing RTA while game data refreshes"}
      </p>
      {controls && (
        <p>
          Mark RTA for a coach or tap a flag to toggle it. Vacation and no
          response count as accounted for. Clearing RTA leaves in-game readiness
          intact.{" "}
          {controls.cpu &&
            "CPU* removes this school from PvP betting and check-ins for the rest of the season. Set autopilot in the game separately."}
        </p>
      )}
      <div className="rt-tabs" role="group" aria-label="Filter teams">
        {Object.entries(tabs).map(([name, rows]) => (
          <button
            type="button"
            key={name}
            aria-pressed={filter === name}
            onClick={() => setFilter(name)}
          >
            {name} {rows.length}
          </button>
        ))}
      </div>
      {message && <p role="status">{message}</p>}
      <div className="rt-grid">
        {visible.map(({ p, status, flags, cpu }) => (
          <article
            key={p.id}
            className={
              p.noResponse24h
                ? "rt-missing"
                : p.onVacation
                  ? "rt-away"
                  : cpu
                    ? "rt-auto"
                    : status
                      ? "rt-done"
                      : ""
            }
          >
            <div className="rt-row">
              <div>
                <h3>
                  {p.team ? <SchoolName name={p.team} size={25} /> : p.name}
                </h3>
                <small>
                  {p.name}
                  {mine === p.id ? " · You" : ""}
                </small>
              </div>
              <div>
                <b>
                  {cpu
                    ? "CPU*"
                    : status
                      ? "✓ Ready"
                      : p.onVacation || p.noResponse24h
                        ? "Accounted for"
                        : "Waiting"}
                </b>
                {status && <small>{status}</small>}
              </div>
            </div>
            {flags.length > 0 && (
              <div className="rt-flags">{flags.join(" · ")}</div>
            )}
            {p.overallRating != null && (
              <small className="rt-rating">
                OVR {p.overallRating}　OFF {p.offenseRating ?? "–"}　DEF{" "}
                {p.defenseRating ?? "–"}
              </small>
            )}
            {controls && (
              <div
                className="rt-controls"
                role="group"
                aria-label={"Manage " + (p.team || p.name)}
              >
                <button
                  type="button"
                  aria-pressed={manual.has(p.id)}
                  disabled={busy || cpu}
                  onClick={() => controls.mark(p, !manual.has(p.id))}
                >
                  {manual.has(p.id) ? "Clear RTA" : "Mark RTA"}
                </button>
                <button
                  type="button"
                  aria-pressed={!!p.onVacation}
                  disabled={busy}
                  onClick={() => controls.flag(p, "onVacation")}
                >
                  Vacation
                </button>
                <button
                  type="button"
                  aria-pressed={!!p.noResponse24h}
                  disabled={busy}
                  onClick={() => controls.flag(p, "noResponse24h")}
                >
                  No response 24h+
                </button>
                {controls.cpu && p.team && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={cpu}
                    onClick={() => controls.cpu?.(p, !cpu)}
                  >
                    {cpu ? "CPU* · Restore user" : "Set CPU*"}
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
      {!visible.length && (
        <p role="status">
          {filter === "Waiting"
            ? "All teams accounted for."
            : "No teams in this group."}
        </p>
      )}
    </section>
  );
}
