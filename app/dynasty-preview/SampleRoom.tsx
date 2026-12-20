"use client";

import { useState } from "react";
import { example } from "@/components/hub/sample";
import { DynastyPanel } from "@/components/DynastyPanel";
import { applyReview, gameLine, type WeekGame } from "@/lib/dynasty";
import { buildWeekSummary, type SeasonData } from "@/lib/season";

const box = "min-w-0 rounded-2xl border border-white/10 bg-[#181a1e] p-5";
const eyebrow =
  "text-[11px] font-black uppercase tracking-[.18em] text-amber-300";
export function SampleRoom({
  room,
  setRoom,
}: {
  room: SeasonData;
  setRoom: (next: SeasonData) => void;
}) {
  const [queued, setQueued] = useState<WeekGame[]>([]);

  const summary = buildWeekSummary(room, 9);
  const review = example(room);
  return (
    <div className="space-y-5">
      <DynastyPanel
        room={room}
        sample={review}
        onReview={async () => ({ review, revision: "sample" })}
        onQueue={(games) => {
          setQueued(games);
          document
            .getElementById("sample-results")
            ?.scrollIntoView({ block: "nearest" });
        }}
        onApply={async (_, selection) =>
          setRoom(applyReview(room, review, selection))
        }
      />
      <div
        aria-live="polite"
        id="sample-results"
        className="grid gap-4 sm:grid-cols-2"
      >
        <section className={box}>
          <h2 className={eyebrow}>Matchup form · {queued.length} drafts</h2>
          {queued.length ? (
            queued.map((g, i) => (
              <div
                className="mt-3 flex items-center gap-3 rounded-xl bg-slate-950 p-3 text-sm"
                key={g.away}
              >
                <span className="text-xs text-slate-500">0{i + 1}</span>
                <strong>{g.away}</strong>
                <span className="text-slate-400">@</span>
                <strong>{g.home}</strong>
              </div>
            ))
          ) : (
            <p className="mt-3 text-sm text-slate-400">
              Use “Fill matchup form” to stage unplayed games here.
            </p>
          )}
          <p className="mt-4 text-xs text-slate-400">
            {room.players.filter((p) => p.overallRating).length} ratings updated
            · No threads created
          </p>
        </section>
        <section className={box}>
          <h2 className={eyebrow}>Discord summary · preview</h2>
          <p className="mt-3 text-sm">
            <strong className="text-emerald-300">
              Ready ({summary.ready.length})
            </strong>{" "}
            · {summary.ready.map((p) => p.team).join(", ")}
          </p>
          <p className="mt-2 text-sm">
            <strong>Waiting</strong> ·{" "}
            {summary.notReady.map((p) => p.team).join(", ")}
          </p>
          <p className="mt-2 text-sm text-amber-200">
            Extension pending · Illinois
          </p>
          {room.dynastyWeek && (
            <div className="mt-3 border-t border-white/10 pt-3 text-sm text-slate-300">
              {room.dynastyWeek.games.map((g) => (
                <p key={g.away}>{gameLine(g)}</p>
              ))}
              <p className="mt-3 text-xs font-bold text-amber-200">
                Private /rta reply · Baylor
              </p>
              <p className="mt-1">
                {room.readyPlayerIdsByWeek[9].includes(1)
                  ? "You’re marked ready to advance for Week 8 2029."
                  : "Baylor hasn’t checked in yet."}{" "}
                {gameLine(room.dynastyWeek.games[0])}
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
