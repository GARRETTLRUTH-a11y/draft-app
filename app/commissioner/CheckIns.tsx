"use client";
import { AdvanceDesk } from "./AdvanceDesk";
import { submitRta } from "@/components/hub/rtaClient";
import type { RtaInput } from "@/lib/rtaActions";
import { useCallback, useEffect, useRef, useState } from "react";
import { TeamReadiness, useRtaFeed } from "@/components/hub/RtaBoard";
import { genesisRoom } from "@/lib/genesisRelease";
import type { SeasonPlayer } from "@/lib/season";
import { supabase } from "@/lib/supabaseClient";
import type { CheckInBoard, StatusField } from "@/lib/commissionerRta";

async function request(path = "/api/genesis/checkins", edit?: object) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in as commissioner.");
  const response = await fetch(path, {
    method: edit ? (path.endsWith("autopilot") ? "POST" : "PUT") : "GET",
    headers: {
      Authorization: "Bearer " + session.access_token,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    body: edit ? JSON.stringify(edit) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw Error(
      response.status === 409
        ? "The league changed. Check the latest status and try again."
        : response.status === 403
          ? "Sign in as the Genesis commissioner."
          : "Could not verify the change. Refresh to check the current status.",
    );
  return response;
}
async function read(): Promise<CheckInBoard> {
  return (await request()).json();
}
export function CheckIns({ refreshInbox }: { refreshInbox: () => unknown }) {
  const [board, setBoard] = useState<CheckInBoard>();
  const [busy, wait] = useState(false);
  const [notice, tell] = useState("");
  const [error, warn] = useState("");
  const writing = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    if (writing.current) return;
    const id = ++generation.current;
    try {
      const next = await read();
      if (id === generation.current) {
        setBoard(next);
        warn("");
        tell("");
      }
    } catch {
      if (id === generation.current)
        warn("Unable to refresh check-ins. Sign in as commissioner and retry.");
    }
  }, []);
  useEffect(() => {
    const start = window.setTimeout(refresh, 0);
    return () => clearTimeout(start);
  }, [refresh]);
  const room = board?.room;
  const feed = useRtaFeed(
    genesisRoom,
    board?.version,
    room?.seasonYear,
    room?.currentWeek,
    refresh,
  );
  async function run(input: Pick<RtaInput, "action" | "time" | "id" | "plan">) {
    if (writing.current || !room || !board) return false;
    writing.current = true;
    generation.current++;
    wait(true);
    warn("");
    tell("");
    try {
      const result = await submitRta({
        ...input,
        version: board.version,
        year: room.seasonYear,
        stage: room.currentWeek,
      });
      if (result.posted)
        tell(
          result.summary +
            (input.action === "status" || input.action === "change"
              ? " · Discord board refreshed"
              : " · Posted to Discord") +
            (result.roomOnly ? " · RTA only" : ""),
        );
      else
        warn(
          input.action === "change" || input.action === "status"
            ? "Discord update unconfirmed. Use Refresh Discord Board to check again."
            : "Saved. Discord delivery unconfirmed. Use Retry notice or Repost advance time.",
        );
      if (result.saved) void refreshInbox();
      return true;
    } catch (e) {
      warn(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Could not confirm delivery. Refresh before retrying.",
      );
      return false;
    } finally {
      try {
        setBoard(await read());
      } catch {
        setBoard(undefined);
      }
      wait(false);
      writing.current = false;
    }
  }
  async function change(
    player: SeasonPlayer,
    field: StatusField | "cpu",
    enabled: boolean,
  ) {
    if (writing.current || !board || !room || !player.team) return;
    const cpu = field === "cpu";
    if (
      cpu &&
      !window.confirm(
        enabled
          ? "Set " +
              player.team +
              " to CPU* for this season? This removes the team from RTA, voids current and future ungraded PvP lines and releases pending stakes. Set autopilot on console separately."
          : "Restore " +
              player.team +
              " as a user? Voided lines will stay void.",
      )
    )
      return;
    writing.current = true;
    generation.current++;
    wait(true);
    warn("");
    tell("");
    try {
      const response = await request(
        cpu ? "/api/genesis/autopilot" : undefined,
        {
          player: player.id,
          team: player.team,
          version: board.version,
          year: room.seasonYear,
          stage: room.currentWeek,
          field,
          enabled,
        },
      );
      const next: CheckInBoard & { notice?: string } = cpu
        ? await read()
        : await response.json();
      setBoard(next);
      const action =
        field === "ready"
          ? enabled
            ? "RTA marked by commissioner"
            : feed?.readyTeams.includes(player.team)
              ? "RTA cleared · Still ready in game"
              : "RTA cleared"
          : (field === "cpu"
              ? "CPU*"
              : field === "onVacation"
                ? "Vacation"
                : "No response 24h+") + (enabled ? " enabled" : " cleared");
      const delivery =
        next.notice === "posted"
          ? " · Discord board updated"
          : next.notice === "already"
            ? " · Discord board current"
            : next.notice === "pending"
              ? " · Saved. Discord retry pending"
              : "";
      tell(player.team + " · " + action + delivery);
    } catch (e) {
      warn(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Could not confirm the save. Check the board before retrying.",
      );
      try {
        setBoard(await read());
      } catch {
        setBoard(undefined);
      }
    } finally {
      writing.current = false;
      wait(false);
    }
  }
  return (
    <section className="rt-console" aria-label="Commissioner RTA">
      <p>
        Check-ins update one weekly message in #advance-time. Green marks ready
        coaches and red marks those still waiting. In-game check-ins appear
        after the next Dynasty sync.
      </p>
      <div className="rt-feedback">
        <span role={error ? "alert" : "status"}>
          {busy
            ? "Updating…"
            : error ||
              notice ||
              (room ? "Commissioner · Team status" : "Loading team check-ins…")}
        </span>
        <button type="button" disabled={busy} onClick={() => void refresh()}>
          Refresh ↻
        </button>
      </div>
      {room && (
        <AdvanceDesk
          key={room.seasonYear + "-" + room.currentWeek}
          room={room}
          feed={feed}
          busy={busy}
          run={run}
        />
      )}
      {room && (
        <TeamReadiness
          room={room}
          feed={feed}
          busy={busy}
          controls={{
            mark: (p, value) => void change(p, "ready", value),
            flag: (p, field) => void change(p, field, !p[field]),
            cpu: (p, value) => void change(p, "cpu", value),
          }}
        />
      )}
    </section>
  );
}
