"use client";
import { useState, useEffect, useCallback } from "react";
import { browserSession } from "@/lib/supabaseClient";
import type { TitleBoard, Plan } from "@/lib/pvpTitles";

export function PvpStatus({ account }: { account: string }) {
  const [board, show] = useState<TitleBoard>(),
    [busy, setBusy] = useState(true),
    [error, fail] = useState(""),
    [notice, tell] = useState("");
  const load = useCallback(
    async (edit?: { version: string; id: string; plan: Plan | "retry" }) => {
      setBusy(true);
      fail("");
      tell("");
      try {
        const session = await browserSession();
        if (!session || session.user.id !== account)
          throw Error("Refresh and sign in as commissioner.");
        const res = await fetch("/api/genesis/pvp/titles", {
          method: edit ? "PUT" : "GET",
          cache: "no-store",
          headers: {
            Authorization: "Bearer " + session.access_token,
            "Content-Type": "application/json",
          },
          body: edit ? JSON.stringify(edit) : undefined,
        });
        const data = await res.json();
        if (!res.ok) throw Error(data.error || "Refresh and try again.");
        show(data.board);
        tell(data.notice || "");
      } catch (e) {
        fail(e instanceof Error ? e.message : "Refresh to try again.");
      } finally {
        setBusy(false);
      }
    },
    [account],
  );
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);
  return (
    <section className="ob">
      <div className="ob-panel">
        <small>
          Discord · {board?.year} {board?.week}
        </small>
        <div className="ob-row">
          <h2>PvP Thread Status</h2>
          <button disabled={busy} onClick={() => load()}>
            Refresh
          </button>
        </div>
        <p>
          ▶️ appears when the bot detects a Twitch or YouTube stream in the
          matchup thread. Choose ⛔️ Force Win/Loss or ✳️ Fair Sim to override
          it. Automatic clears your label. A final score takes priority ✅.
        </p>
        <p>
          These controls only edit the title. Handle the game on the console and
          use <a href="#rulings">Rulings</a> for official results and wagers.
        </p>
        <p>
          When a new week’s PvP threads are posted, Genesis archives completed
          games from the previous PvP week. Threads stay unlocked and their
          messages remain available in Discord. Unfinished games stay open.
        </p>
        {board?.archive && (
          <p className="ob-note" role="status">
            Previous PvP Week · {board.archive.archived} archived
            {board.archive.pending > 0 &&
              " · " + board.archive.pending + " pending"}
            {board.archive.skipped > 0 &&
              " · " + board.archive.skipped + " skipped"}
          </p>
        )}
        {error && (
          <p role="alert" className="ob-error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="ob-note">
            {notice}
          </p>
        )}
        {busy && <p role="status">Checking matchup status…</p>}
        {board && !board.games.length && (
          <p>No posted PvP threads this week.</p>
        )}
        {board?.games.map((g) => (
          <article key={g.id}>
            <div className="ob-row">
              <strong data-verbatim>{g.title}</strong>
              <small>{g.score ? "Final " + g.score : g.marker === "live" ? "In Progress" : g.status}</small>
            </div>
            <div
              className="ob-actions"
              role="group"
              aria-label={g.away + " at " + g.home}
            >
              {g.editable &&
                (["normal", "sim", "force"] as const).map((plan) => (
                  <button
                    type="button"
                    key={plan}
                    aria-pressed={g.plan === plan}
                    className={g.plan === plan ? "ob-try" : ""}
                    disabled={busy || g.plan === plan}
                    onClick={() =>
                      load({ version: board.version, id: g.id, plan })
                    }
                  >
                    {plan === "normal"
                      ? "Automatic"
                      : plan === "sim"
                        ? "✳️ Fair Sim"
                        : "⛔️ Force Win/Loss"}
                  </button>
                ))}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  load({ version: board.version, id: g.id, plan: "retry" })
                }
              >
                Sync Title
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
