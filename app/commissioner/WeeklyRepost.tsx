"use client";
import { useState } from "react";
import { browserSession } from "@/lib/supabaseClient";
import type { inspectWeekly } from "@/lib/weeklyRepost";
type Report = Awaited<ReturnType<typeof inspectWeekly>>;
export function WeeklyRepost() {
  const [report, setReport] = useState<Report>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function run() {
    setBusy(true);
    setError("");
    try {
      const session = await browserSession();
      if (!session) throw Error("Sign in as commissioner.");
      const r = await fetch("/api/genesis/week", {
        method: "PUT",
        headers: {
          authorization: "Bearer " + session.access_token,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "inspectWeekly" }),
        cache: "no-store",
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Refresh the weekly report.");
      setReport(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to check Discord.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="gd-tools">
      <h2>Weekly Preview</h2>
      <p>
        Review the bot’s recent editions and compare the league’s weekly
        rankings.
      </p>
      <button className="gh-btn" disabled={busy} onClick={() => void run()}>
        {busy ? "Checking Discord…" : "Review Weekly Preview"}
      </button>
      {error && <p role="alert">{error}</p>}
      {report && (
        <section style={{ overflowWrap: "anywhere" }}>
          <a href={report.url}>#weekly-preview</a>
          {report.previous.map((p) => (
            <p key={p.id}>
              <a href={report.url + "/" + p.id}>{p.title}</a> · {p.size}{" "}
              characters · {p.reactions} reactions
            </p>
          ))}
          <details>
            <summary>Weekly Rankings Examples</summary>
            {report.guideUrl && <a href={report.guideUrl}>#weekly-rankings</a>}
            {report.guide.map((s, i) => (
              <p key={i} style={{ whiteSpace: "pre-wrap", margin: "1rem 0" }}>
                {s}
              </p>
            ))}
          </details>
        </section>
      )}
    </section>
  );
}
