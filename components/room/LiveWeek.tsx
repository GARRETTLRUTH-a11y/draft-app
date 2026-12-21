"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { LiveWeekInfo } from "@/lib/previewRoom";
import "./liveWeek.css";

export function LiveWeek({
  live,
  game,
}: {
  live: LiveWeekInfo;
  game?: string;
}) {
  const [status, show] = useState("");
  const [busy, wait] = useState(false);
  if (!live) return null;
  const aligned = live.current === game;
  const behind = !!game && live.next === game && !aligned;
  async function check() {
    wait(true);
    show("");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw Error();
      const res = await fetch("/api/genesis/room?prompt=1", {
        cache: "no-store",
        headers: { authorization: "Bearer " + session.access_token },
      });
      if (!res.ok) throw Error();
      const result = await res.json();
      if (result.label !== live?.heading) {
        show("The live room changed. Refresh before continuing.");
        return;
      }
      if (!result.checked) throw Error();
      show(
        result.postedAt
          ? "Found the " +
              result.label +
              " check-in on Discord · " +
              new Date(result.postedAt).toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
                timeZoneName: "short",
              }) +
              ". No need to post again."
          : "No matching check-in in the last 25 messages. Check the channel before posting a reminder.",
      );
    } catch {
      show(
        "Couldn’t confirm delivery. Check the live Discord channel before posting again.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <aside className="live-week" aria-label="Live RTA and Discord">
      <div>
        <div className="lw-tag">
          Live RTA · {live.current}{" "}
          <span>In game · {game || "Unverified"}</span>
        </div>
        <h2>
          {aligned
            ? "Already on " + game
            : behind
              ? "Open " + game + " in live RTA"
              : "Check the live week"}
        </h2>
        {aligned ? (
          <p>
            Leave the week where it is. If the check-in is missing, use{" "}
            <strong>Post Quick Reminder Link</strong> under Commissioner View →
            Current Week. Review the @everyone option first.
          </p>
        ) : behind ? (
          <p>
            Once {live.current} is finished, open Commissioner View → Current
            Week. Confirm it still shows {live.current}, then choose{" "}
            <strong>Advance to {game}</strong> once. Both Set &amp; Advance and
            Skip reset check-ins and post to Discord with @everyone.
          </p>
        ) : (
          <p>
            Confirm the console schedule and refresh before advancing. A
            mismatch needs review.
          </p>
        )}
        <small>
          Preview only · Live changes and Discord posts happen in the original
          room.
        </small>
      </div>
      <div className="lw-actions">
        <button type="button" onClick={check} disabled={busy}>
          {busy ? "Checking…" : "Check Discord post"}
        </button>
        <a href={live.url} target="_blank" rel="noopener noreferrer">
          Open live RTA ↗
        </a>
      </div>
      {status && <p role="status">{status}</p>}
    </aside>
  );
}
