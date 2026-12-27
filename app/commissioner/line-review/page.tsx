"use client";
import { useState } from "react";
import { browserSession } from "@/lib/supabaseClient";
export default function Review() {
  const [r, set] = useState<{
      message: string;
      id?: string;
      repair?: boolean;
      url?: string;
    }>({ message: "" }),
    [busy, wait] = useState(false);
  async function run(write: boolean) {
    wait(true);
    try {
      const s = await browserSession();
      if (!s) throw Error();
      const res = await fetch("/api/genesis/line-review", {
        method: write ? "POST" : "GET",
        headers: {
          authorization: "Bearer " + s.access_token,
          "Content-Type": "application/json",
        },
        body: write
          ? JSON.stringify({ id: r.id, confirm: "NC State -7.5" })
          : undefined,
        cache: "no-store",
      });
      set(await res.json());
    } catch {
      set({ message: "Refresh to verify." });
    } finally {
      wait(false);
    }
  }
  return (
    <main
      style={{
        margin: "5% auto",
        maxWidth: 600,
        padding: 24,
        background: "#112333",
        color: "white",
        lineHeight: 1.65,
      }}
    >
      <h1>Commissioner · Line Review</h1>
      <button disabled={busy} onClick={() => run(false)}>
        Check Week 6 Matchup
      </button>
      <p style={{ whiteSpace: "pre-wrap" }} role="status">
        {busy ? "Checking…" : r.message}
      </p>
      {r.id && (
        <button disabled={busy} onClick={() => run(true)}>
          {r.repair
            ? "Verify & Sync Discord Only"
            : "Set NC State -7.5, Back Up & Reset Picks, Notify Thread"}
        </button>
      )}
      {r.url && <a href={r.url}>View Discord Correction</a>}
    </main>
  );
}
