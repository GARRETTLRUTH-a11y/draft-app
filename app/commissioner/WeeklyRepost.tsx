"use client";
import { useState } from "react";
import { browserSession } from "@/lib/supabaseClient";
import type { inspectWeekly, replaceWeekly } from "@/lib/weeklyRepost";
type Report = Awaited<ReturnType<typeof inspectWeekly>>;
export function WeeklyRepost() {
  const [layout,setLayout]=useState<{url:string;updated:number;total:number;images:number}>();
  const [watch,setWatch]=useState<{done?:boolean;week:number;revision:string;url:string;text:string;count:number}>();
  const [coverage,setCoverage]=useState("");
  const [repair,setRepair]=useState<{done?:boolean;week:number;revision:string;url:string;kept:number;total:number;tail:string;missing:string[]}>();
  const [logos,setLogos]=useState("");
  const [edition, setEdition] =
    useState<Awaited<ReturnType<typeof replaceWeekly>>>();
  const [report, setReport] = useState<Report>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function run(action = "inspectWeekly") {
    setBusy(true);
    if (action !== "replaceEdition") setEdition(undefined);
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
        body: JSON.stringify({
          action:action==="applyWatch"?"stability":action==="finish"?"completeWeekly":action,
          revision: action==="applyWatch"?watch?.revision:action==="finish"?repair?.revision:action === "replaceEdition" ? edition?.revision : undefined,
        }),
        cache: "no-store",
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Refresh the weekly report.");
      if(action==="stability"||action==="applyWatch"){setWatch(data);return;}
      if(action==="jobs"){setCoverage(data.coverage);return;}
      if(action==="completeWeekly"||action==="finish"){setRepair(data);return;}
      if(action==="layout"){setLayout(data);return;}
      if(action==="logos"){setLogos(data.count+" of "+data.total+" school emojis verified in Discord. Each sync adds up to six missing logos.");return;}
      if (action === "inspectWeekly") setReport(data);
      else setEdition(data);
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
      <button className="gh-btn" disabled={busy} onClick={()=>void run("logos")}>Sync School Emojis</button><p>{logos}</p>
      <button className="gh-btn" disabled={busy} onClick={()=>void run("stability")}>Preview Coach Stability Addition</button>
      {watch&&(watch.done?<p role="status">Verified Coach Stability for {watch.count} schools in <a href={watch.url}>Week {watch.week}</a>. Existing messages kept.</p>:<section>
        <h3>Coach Stability · Week {watch.week}</h3>
        <p style={{whiteSpace:"pre-wrap"}}>{watch.text}</p>
        <button className="gh-btn" disabled={busy} onClick={()=>void run("applyWatch")}>Add Coach Stability To Week {watch.week} In Place</button>
      </section>)}
      <button className="gh-btn" disabled={busy} onClick={()=>void run("jobs")}>Check Job Tracker Data</button><p>{coverage}</p>
      <button className="gh-btn" disabled={busy} onClick={()=>void run("completeWeekly")}>Review Missing Posts</button>
      {repair&&(repair.done?<p role="status">Verified {repair.total} posts in Discord and the News Room feed. Kept {repair.kept} existing posts. <a href={repair.url}>Open Week {repair.week}</a></p>:
       <section><h3>Week {repair.week} · Keep {repair.kept} Posts · Add {repair.missing.length}</h3>
        <p>Last Published Lines</p><p>{repair.tail}</p>
        {repair.missing.map((text,i)=><p key={i} style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{text}</p>)}
        <button className="gh-btn" disabled={busy} onClick={()=>void run("finish")}>Complete Week {repair.week} Quietly And Update Links</button>
       </section>)}
      {error && <p role="alert">{error}</p>}
      {report && (
        <section style={{ overflowWrap: "anywhere" }}>
          <button className="gh-btn" disabled={busy} onClick={()=>void run("layout")}>Remove Weekly Graphics And Separate Games In Place</button>
          {layout&&<p role="status">Verified {layout.total} posts · {layout.updated} edited · {layout.images} images kept on website only. <a href={layout.url}>Open Updated Edition</a></p>}
          <a href={report.url}>#weekly-preview</a>
          {report.previous.map((p) => (
            <p key={p.id}>
              <a href={report.url + "/" + p.id}>{p.title}</a> · {p.size}{" "}
              characters · {p.reactions} reactions
            </p>
          ))}
          {!edition && (
            <button
              className="gh-btn"
              disabled={busy}
              onClick={() => void run("reviewEdition")}
            >
              Build Replacement Preview
            </button>
          )}
          {edition &&
            ("receipt" in edition ? (
              <p role="status">
                <a href={edition.receipt.url}>
                  Open Week {edition.week} in Discord
                </a>{" "}
                · Verified {edition.receipt.posted} new posts and removed{" "}
                {edition.receipt.removed} originals.
              </p>
            ) : (
              <section>
                <h3>
                  Week {edition.week} · {edition.season} ·{" "}
                  {edition.parts.length}{" "}
                  {edition.cleanup ? "Verified Live Posts" : "New Posts"}
                </h3>
                {edition.cleanup ? (
                  <p>
                    All replacement posts match the archive. Remove the{" "}
                    {edition.old.length} remaining originals without reposting.
                    The original text is backed up. Old links will expire.
                  </p>
                ) : (
                  <p>
                    {edition.graphics} website-only graphics · {edition.boxes} games with team stats. Posts will be sent
                    quietly and verified before deleting the{" "}
                    {edition.old.length} originals. Their text is archived
                    privately. Old links will expire. RTA, matchups and the
                    league week stay unchanged.
                  </p>
                )}
                <details>
                  <summary>Original Posts</summary>
                  {edition.old.map((m) => (
                    <p key={m.id} style={{ whiteSpace: "pre-wrap" }}>
                      {m.content}
                    </p>
                  ))}
                </details>
                {edition.parts.map((part, i) => (
                  <details key={i}>
                    <summary>
                      Part {i + 1} · {part.length} characters
                    </summary>
                    <p style={{ whiteSpace: "pre-wrap" }}>{part}</p>
                  </details>
                ))}
                {edition.unchanged ? (
                  <p>This edition is already live.</p>
                ) : (
                  <button
                    className="gh-btn"
                    disabled={busy}
                    onClick={() => void run("replaceEdition")}
                  >
                    {edition.cleanup
                      ? "Finish Removing Originals"
                      : "Replace Week " + edition.week + " Preview in Discord"}
                  </button>
                )}
              </section>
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
