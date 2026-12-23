"use client";

import Link from "next/link";
import { createContext, useContext, useState } from "react";
import {
  gameLine,
  type Review,
  type Selection,
  type WeekGame,
} from "@/lib/dynasty";
import { formatWeekLabel, type SeasonData } from "@/lib/season";

const GenesisRoom = createContext({ enabled: false, weekTools: false });
export function useGenesisRoom() {
  return useContext(GenesisRoom);
}
export function GenesisProvider({
  children,
  enabled,
  weekTools = false,
}: {
  weekTools?: boolean;
  children: React.ReactNode;
  enabled: boolean;
}) {
  return (
    <GenesisRoom.Provider value={{ enabled, weekTools }}>
      {children}
    </GenesisRoom.Provider>
  );
}

type Props = {
  room: SeasonData;
  onQueue: (games: WeekGame[]) => void;
  onReview: () => Promise<{ review: Review; revision: string }>;
  onApply: (revision: string, selection: Selection) => Promise<void>;
  sample?: Review;
};
const action =
  "rounded-xl bg-cyan-300 px-4 py-3 text-sm font-black text-slate-950 transition hover:bg-cyan-200 disabled:opacity-40 disabled:cursor-not-allowed";
const caption =
  "text-[11px] font-bold uppercase tracking-[.16em] text-slate-400";

export function DynastyPanel({
  room,
  onReview,
  onQueue,
  onApply,
  sample,
}: Props) {
  const { enabled, weekTools } = useContext(GenesisRoom);
  const [review, setReview] = useState<Review | undefined>(sample);
  const [revision, setRevision] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [selection, setSelection] = useState<Selection>({
    ready: [],
    ratings: false,
    schedule: false,
  });
  if (!enabled && !sample) return null;

  async function run(save: boolean) {
    setBusy(true);
    setMessage("");
    try {
      if (save) {
        await onApply(revision, selection);
        setReview(undefined);
        setMessage(
          sample
            ? "Sample updated below. Nothing was sent."
            : "Room updated. No Discord post was sent.",
        );
      } else {
        const result = await onReview();
        setReview(result.review);
        setRevision(result.revision);
        setSelection({ ready: [], ratings: false, schedule: false });
      }
    } catch (e) {
      setReview(undefined);
      setMessage(
        e instanceof Error ? e.message : "Refresh the room and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const candidates =
    review?.rows.filter((r) => r.eligible).map((r) => r.id) ?? [];
  const ratings = review?.rows.filter((r) => r.ratings).length ?? 0;
  const roomReady = room.readyPlayerIdsByWeek[room.currentWeek] || [];
  const heading = room.periodLabel?.trim() || formatWeekLabel(room.currentWeek);
  return (
    <section className="rounded-3xl border border-cyan-400/30 bg-slate-900 p-4 text-white shadow-xl sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className={caption + " text-cyan-300"}>Genesis 27 · Dynasty API</p>
          <h2 className="mt-1 text-2xl font-black tracking-tight">
            {heading} check-in{" "}
            <span className="text-slate-400">/ {room.seasonYear}</span>
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            {roomReady.length} of {room.players.length} ready in RTA ·{" "}
            {room.sourceDraftId ? "Draft roster linked" : "Season roster"}
          </p>
        </div>
        {!sample && weekTools && (
          <Link
            className="rounded-xl bg-amber-300 px-4 py-3 text-sm font-black text-slate-950"
            href="/commissioner#weekly"
          >
            Prepare week and review PvPs →
          </Link>
        )}
        {(!sample || !review) && (
          <button className={action} disabled={busy} onClick={() => run(false)}>
            {busy
              ? "Working…"
              : sample
                ? "Review again"
                : review
                  ? "Check again"
                  : "Review Dynasty sync"}
          </button>
        )}
      </header>
      {message && (
        <p
          role="status"
          className="mt-3 rounded-xl bg-white/5 p-3 text-sm text-amber-100"
        >
          {message}
        </p>
      )}
      {review && (
        <>
          <div className="my-4 flex flex-wrap items-center justify-between gap-2 border-y border-white/10 py-3 text-sm text-slate-300">
            <span>
              {sample
                ? "Illustrative snapshot"
                : "EA sync · " +
                  new Date(review.week.syncedAt).toLocaleString()}
            </span>
            <span>
              {review.rows.filter((r) => r.eaReady).length} ready in game ·{" "}
              {candidates.length} eligible to add
            </span>
          </div>
          {review.warnings.map((w) => (
            <p className="mb-3 text-sm text-amber-200" key={w}>
              {w}
            </p>
          ))}
          <fieldset
            disabled={!sample && enabled}
            className="grid min-w-0 items-start gap-5 lg:grid-cols-[1.5fr_1fr]"
          >
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className={caption}>Team · coach</h3>
                {candidates.length > 0 && (
                  <button
                    disabled={busy}
                    className="text-sm font-bold text-cyan-300"
                    onClick={() =>
                      setSelection({
                        ...selection,
                        ready:
                          selection.ready.length === candidates.length
                            ? []
                            : candidates,
                      })
                    }
                  >
                    {selection.ready.length === candidates.length
                      ? "Clear selection"
                      : "Select eligible (" + candidates.length + ")"}
                  </button>
                )}
              </div>
              <div className="max-h-96 overflow-y-auto rounded-xl border border-white/10 bg-slate-950/50">
                {review.rows.map((r) => (
                  <label
                    key={r.id}
                    className="flex items-center gap-3 border-b border-white/5 px-3 py-3 last:border-0"
                  >
                    <input
                      type="checkbox"
                      aria-label={"Add " + r.team + " to ready"}
                      disabled={busy || !r.eligible}
                      checked={r.roomReady || selection.ready.includes(r.id)}
                      onChange={(e) =>
                        setSelection({
                          ...selection,
                          ready: e.target.checked
                            ? [...selection.ready, r.id]
                            : selection.ready.filter((id) => id !== r.id),
                        })
                      }
                      className="size-4 shrink-0 accent-cyan-300 disabled:opacity-40"
                    />
                    <span className="min-w-0 flex-1">
                      <strong className="block text-sm">
                        {r.team || "Unassigned"}
                      </strong>
                      <span className="block text-xs text-slate-400">
                        {r.name}
                        {r.result && " · " + r.result}
                      </span>
                      {selection.ratings && r.ratings && (
                        <span className="block text-xs text-cyan-200">
                          OVR / OFF / DEF · {r.ratings.join(" / ")}
                        </span>
                      )}
                    </span>
                    <span className="text-right text-xs">
                      <span
                        className={
                          r.eaReady ? "text-emerald-300" : "text-slate-400"
                        }
                      >
                        {r.eaReady === null
                          ? "Unmatched"
                          : r.eaReady
                            ? "EA ready"
                            : "EA waiting"}
                      </span>
                      <span
                        className={
                          "mt-1 block font-bold " +
                          (r.note
                            ? "text-amber-200"
                            : r.roomReady
                              ? "text-emerald-300"
                              : "text-slate-300")
                        }
                      >
                        {r.note || (r.roomReady ? "RTA ready" : "RTA waiting")}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <h3 className={caption}>
                Head-to-head · {review.week.games.length}
              </h3>
              <div className="mt-3 space-y-2">
                {review.week.games.map((g) => (
                  <div
                    key={g.away + g.home}
                    className="rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm font-bold"
                  >
                    {gameLine(g)}
                    {!g.final && (
                      <div className="mt-1 text-xs font-medium text-cyan-200">
                        {review.queue.some(
                          (q) => q.away === g.away && q.home === g.home,
                        )
                          ? "Needs a thread"
                          : "Already listed"}
                      </div>
                    )}
                  </div>
                ))}
                {!review.week.games.length && (
                  <p className="text-sm text-slate-400">
                    No matching PvP games found for this week.
                  </p>
                )}
              </div>
              {!!review.queue.length && (
                <button
                  disabled={busy}
                  onClick={() => onQueue(review.queue)}
                  className="mt-3 w-full rounded-xl border border-cyan-400/40 px-4 py-3 text-sm font-bold text-cyan-200 hover:bg-cyan-400/10 disabled:opacity-40"
                >
                  Fill matchup form ({review.queue.length})
                </button>
              )}
              <div className="mt-4 space-y-3 text-sm text-slate-200">
                {ratings > 0 && (
                  <label className="flex items-start gap-2">
                    <input
                      className="mt-1 accent-cyan-300"
                      type="checkbox"
                      disabled={busy}
                      checked={selection.ratings}
                      onChange={(e) =>
                        setSelection({
                          ...selection,
                          ratings: e.target.checked,
                        })
                      }
                    />
                    Update {ratings} teams’ ratings
                  </label>
                )}
                {!!review.week.games.length && (
                  <label className="flex items-start gap-2">
                    <input
                      className="mt-1 accent-cyan-300"
                      type="checkbox"
                      disabled={busy}
                      checked={selection.schedule}
                      onChange={(e) =>
                        setSelection({
                          ...selection,
                          schedule: e.target.checked,
                        })
                      }
                    />
                    Include these games in Discord summaries and private /rta
                    replies
                  </label>
                )}
              </div>
            </div>
          </fieldset>
          {!sample && enabled ? (
            <p className="mt-4 text-sm text-amber-200">
              Review only. Use the original room controls for check-ins and
              lines.
            </p>
          ) : (
            <footer className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-4">
              <p className="max-w-lg text-xs leading-5 text-slate-400">
                Existing check-ins stay ready. Saving won’t post to Discord,
                settle picks or advance the week.
              </p>
              <button
                disabled={
                  busy ||
                  !(
                    selection.ready.length ||
                    selection.ratings ||
                    selection.schedule
                  )
                }
                onClick={() => run(true)}
                className={action}
              >
                {sample ? "Apply to sample" : "Save to room"}
                {selection.ready.length
                  ? " · +" + selection.ready.length + " ready"
                  : ""}
              </button>
            </footer>
          )}
        </>
      )}
    </section>
  );
}
