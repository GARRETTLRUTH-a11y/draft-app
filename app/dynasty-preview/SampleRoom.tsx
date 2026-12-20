"use client";

import { useState } from "react";
import { DynastyPanel } from "@/components/DynastyPanel";
import {
  applyReview,
  gameLine,
  type Review,
  type WeekGame,
} from "@/lib/dynasty";
import {
  buildWeekSummary,
  createSeasonDataFromDraft,
  type SeasonData,
} from "@/lib/season";

const schools = [
  "Baylor",
  "Houston",
  "LSU",
  "Tennessee",
  "SMU",
  "Missouri",
  "Illinois",
  "NC State",
];
const drafters = schools.map((_, index) => ({
  id: index + 1,
  name: "Coach " + String.fromCharCode(65 + index),
}));
const initial: SeasonData = {
  ...createSeasonDataFromDraft("Genesis 27", "sample", {
    drafters,
    picks: drafters.map((d, i) => ({
      drafter: d.name,
      item: { name: schools[i] },
    })),
  }),
  seasonYear: 2029,
  currentWeek: 9,
  readyPlayerIdsByWeek: { 9: [2, 6] },
  extensionRequests: [
    {
      id: "demo",
      week: 9,
      playerId: 7,
      status: "pending",
      requestedAt: "2029-10-10",
      requestedUntilDate: "2029-10-12",
    },
  ],
};
const games = [
  { away: "Houston", home: "Baylor", final: "24–31" },
  { away: "LSU", home: "Tennessee", final: null },
  { away: "Missouri", home: "SMU", final: null },
];
function example(room: SeasonData): Review {
  return {
    week: {
      stage: 9,
      label: "Week 8",
      year: 2029,
      syncedAt: "2029-10-10T12:30:00Z",
      games,
    },
    queue: games.slice(1),
    warnings: [
      "NC State has no unique match. Its check-in will stay unchanged.",
    ],
    rows: room.players.map((p, i) => {
      const roomReady = room.readyPlayerIdsByWeek[9].includes(p.id);
      const eaReady = i === 7 ? null : [0, 1, 4, 6].includes(i);
      const note = i === 6 ? "Extension" : i === 7 ? "Check team" : "";
      return {
        id: p.id,
        team: p.team!,
        name: p.name,
        roomReady,
        eaReady,
        note,
        result: [
          "W 31–24",
          "L 24–31",
          "at Tennessee",
          "vs LSU",
          "vs Missouri",
          "at SMU",
          "Bye",
          "",
        ][i],
        eligible: !!eaReady && !roomReady && !note,
        ratings: i === 7 ? undefined : [89 - i, 91 - i, 87 - i],
      };
    }),
  };
}
const box = "min-w-0 rounded-2xl border border-white/10 bg-slate-900 p-5";
const eyebrow =
  "text-[11px] font-black uppercase tracking-[.18em] text-cyan-300";
export function SampleRoom() {
  const [room, setRoom] = useState(initial);
  const [queued, setQueued] = useState<WeekGame[]>([]);
  const [revision, setRevision] = useState(0);
  const summary = buildWeekSummary(room, 9);
  const review = example(room);
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-6 text-white sm:px-7 sm:py-10">
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-3">
              <span className="whitespace-nowrap rounded-md bg-amber-300 px-2 py-1 text-[10px] font-black uppercase tracking-widest text-slate-950">
                Sample data
              </span>
              <span className={eyebrow}>Commissioner preview</span>
            </div>
            <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
              Ready to Advance
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              Try a check-in or fill the matchup form. Changes stay on this
              page.
            </p>
          </div>
          <button
            className="rounded-xl border border-white/20 px-4 py-2 text-sm font-bold hover:bg-white/10"
            onClick={() => {
              setRoom(initial);
              setQueued([]);
              setRevision(revision + 1);
            }}
          >
            Reset demo
          </button>
        </header>
        <DynastyPanel
          key={revision}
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
              {room.players.filter((p) => p.overallRating).length} ratings
              updated · No threads created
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
                <p className="mt-3 text-xs font-bold text-cyan-200">
                  Private /rta reply · Baylor
                </p>
                <p className="mt-1">
                  You’re marked ready to advance for Week 8 2029.{" "}
                  {gameLine(room.dynastyWeek.games[0])}
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
