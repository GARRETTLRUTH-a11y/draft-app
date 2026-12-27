"use client";
import { advancePolicy, requestGuidance } from "@/lib/advancePolicy";
import { useEffect, useRef, useState } from "react";
import {
  deadline,
  expected,
  localLabel,
  timeValue,
  activeRequest,
} from "@/lib/rtaActions";
import {
  formatWeekLabel,
  type SeasonData,
  type SeasonPlayer,
} from "@/lib/season";
import { submitRta } from "./rtaClient";
import "./extension.css";

export function ExtensionButton({
  room,
  player,
  refresh,
  busy,
  allow = true,
}: {
  room: SeasonData;
  player: SeasonPlayer;
  refresh?: () => void;
  busy?: boolean;
  allow?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, describe] = useState("");
  const [time, choose] = useState("");
  const [saving, wait] = useState(false);
  const [error, warn] = useState("");
  const [sent, tell] = useState("");
  const prior = activeRequest(room, player.id);
  const available =
    allow &&
    (!prior || prior.status === "denied") &&
    (!sent || prior?.status === "denied");
  useEffect(() => {
    if (!available || !refresh) return;
    function reveal() {
      if (location.hash === "#extension" && ref.current && !ref.current.open)
        ref.current.showModal();
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [available, refresh]);
  async function submit() {
    if (saving) return;
    wait(true);
    warn("");
    try {
      const iso = timeValue(time);
      if (Date.parse(iso) <= Date.now())
        throw Error("Choose a future play time.");
      const result = await submitRta({
        action: "request",
        player: player.id,
        team: player.team,
        stage: room.currentWeek,
        year: room.seasonYear,
        time: iso,
        reason,
      });
      ref.current?.close();
      tell(
        result.posted
          ? "Request sent to the commissioner and Discord."
          : "Saved for commissioner review. Discord delivery wasn’t confirmed.",
      );
      window.dispatchEvent(new Event("genesis:refresh"));
      refresh?.();
    } catch (e) {
      warn(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Could not confirm the request. Refresh to check its status.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {prior && (
        <p className="gx-receipt" role="status">
          {prior.status === "granted"
            ? "Approved · " +
              (prior.grantedUntil
                ? localLabel(prior.grantedUntil)
                : deadline(room))
            : prior.status === "denied"
              ? "Extension denied · Advance unchanged"
              : "Pending · " + expected(prior)}
        </p>
      )}
      {sent && (!prior || prior.status === "pending") && (
        <p className="gx-receipt" role="status">
          {sent}
        </p>
      )}
      {available && (
        <>
          <button
            type="button"
            className="gx-button"
            disabled={busy || saving}
            onClick={() => ref.current?.showModal()}
          >
            Request extension
          </button>
          <dialog
            ref={ref}
            className="gx-dialog"
            aria-labelledby="gx-heading"
            onCancel={(e) => {
              if (saving) e.preventDefault();
            }}
            onClose={() => {
              if (location.hash === "#extension")
                window.history.replaceState(
                  null,
                  "",
                  location.pathname + location.search,
                );
            }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <div className="gx-tag">
                {player.team} ·{" "}
                {room.periodLabel || formatWeekLabel(room.currentWeek)}
              </div>
              <h2 id="gx-heading">Request extension</h2>
              <p>Current advance · {deadline(room)}</p>
              <p>{advancePolicy}</p>
              <p>{requestGuidance}</p>
              <label>
                Why do you need more time?
                <textarea
                  rows={3}
                  maxLength={300}
                  required
                  value={reason}
                  onChange={(e) => describe(e.target.value)}
                  placeholder="My opponent and I can play tomorrow evening."
                />
              </label>
              <label>
                When do you expect to play?
                <input
                  type="datetime-local"
                  value={time}
                  required
                  onChange={(e) => choose(e.target.value)}
                />
              </label>
              <small>
                {time && Number.isFinite(Date.parse(time))
                  ? localLabel(new Date(time).toISOString())
                  : "Use your local time · " +
                    Intl.DateTimeFormat()
                      .resolvedOptions()
                      .timeZone.replaceAll("_", " ")}
              </small>
              <p>
                Discord will show your team, reason and play time.
              </p>
              {error && <p role="alert">{error}</p>}
              <div className="gx-actions">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => ref.current?.close()}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gx-button"
                  disabled={saving || !reason.trim() || !time}
                >
                  {saving ? "Sending…" : "Send request"}
                </button>
              </div>
            </form>
          </dialog>
        </>
      )}
    </>
  );
}
