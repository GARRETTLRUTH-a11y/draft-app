"use client";
import type { TitleBoard } from "@/lib/pvpTitles";
export function PvpStatus({
  game,
  busy,
  sync,
}: {
  game: TitleBoard["games"][number];
  busy: boolean;
  sync: (plan: "normal" | "retry") => void;
}) {
  return (
    <div className="dc-head">
      <span data-verbatim>Discord · {game.title}</span>
      {game.editable && game.plan !== "normal" && (
        <button disabled={busy} onClick={() => sync("normal")}>
          Clear Old Label
        </button>
      )}
      <button disabled={busy} onClick={() => sync("retry")}>
        Sync Title
      </button>
    </div>
  );
}
