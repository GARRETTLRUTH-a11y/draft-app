"use client";
import { nextFilmReady } from "../film-vault/Vault";

import { PreAdvancePanel, PriorWeek } from "./PreAdvancePanel";
import {
  FixtureNames,
  FixtureScore,
  Matchup,
  SchoolName,
  Scores,
} from "@/components/School";
import Link from "next/link";
import { advancePlan } from "@/lib/advancePlan";
import { AdvancePlanFields } from "./AdvancePlanFields";
import { formatAdvanceWindow } from "@/lib/season";
import type { Waiting } from "@/lib/postAdvance";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { WeekReview, Options, Purpose } from "@/lib/weekPrep";

type Receipt = {
  label: string;
  advanced: boolean;
  threads: string[];
  prompt: boolean;
  reports: number;
};
const stamp = (s: string) =>
  new Date(s).toLocaleString("en-US", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
    timeZoneName: "short",
  });
const signed = (n: number) => (n > 0 ? "+" + n : String(n));
const defaults = (r: WeekReview): Options => ({
  prompt: r.check.include,
  recap: r.check.recap ? r.check.withRecap : undefined,
  coverage: r.check.include && !r.preview ? r.check.coverage : undefined,
  deadline: r.deadline,
  startAt: r.startAt,
  endAt: r.endAt,
  lines: r.games.flatMap((g) =>
    g.draft && g.line
      ? [
          {
            key: g.key,
            include: g.draft.include,
            neutral: g.draft.neutral,
            spread: g.line.spread,
          },
        ]
      : [],
  ),
});

export function WeekPrep({
  preview,
  onSaved,
}: {
  preview: boolean;
  onSaved?: () => Promise<unknown>;
}) {
  const [retry, setRetry] = useState(false);
  const [waiting, setWaiting] = useState<Waiting>();
  const [publishing, setPublishing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [runCount, advanceCount] = useState(0);
  const [purpose, setPurpose] = useState<Purpose>("week");
  const linesOnly = purpose === "lines";
  const [review, show] = useState<WeekReview>();
  const [options, change] = useState<Options>({});
  const [verified, verify] = useState(false);
  const [receipt, done] = useState<Receipt>();
  const inFlight = useRef(false);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [login, signIn] = useState(false);
  const [checkedAt, checkTime] = useState(() => Date.now());
  const schedule = review?.needsPlan ? advancePlan(options, checkedAt) : null;
  const dirty =
    review && JSON.stringify(options) !== JSON.stringify(defaults(review));
  const mode = preview ? "Preview" : "Live";
  const recheck = useEffectEvent(() => {
    if (waiting && !document.hidden) void run("postAdvance", {}, "week", true);
  });
  useEffect(() => {
    if (!waiting || busy || syncing) return;
    const timer = window.setInterval(() => recheck(), 60000);
    return () => window.clearInterval(timer);
  }, [waiting, busy, syncing]);

  async function run(
    action: "prepare" | "approve" | "postAdvance",
    edits: Options = {},
    nextPurpose: Purpose = purpose,
    automatic = false,
  ) {
    if (
      inFlight.current ||
      syncing ||
      busy ||
      (action === "approve" && (!verified || dirty || !review))
    )
      return;
    if (
      action === "approve" &&
      review?.needsPlan &&
      advancePlan(edits, Date.now()).error
    ) {
      checkTime(Date.now());
      verify(false);
      document.getElementById("advance-plan")?.scrollIntoView();
      return;
    }
    inFlight.current = true;
    setRetry(false);
    let focusResult = !automatic;
    if (action !== "postAdvance") setWaiting(undefined);
    if (action === "postAdvance" || purpose !== nextPurpose) show(undefined);
    setPublishing(action === "approve");
    if (
      action !== "approve" &&
      nextPurpose === "week" &&
      !preview &&
      !automatic
    )
      advanceCount((n) => n + 1);
    setPurpose(nextPurpose);
    wait(true);
    warn("");
    signIn(false);
    verify(false);
    done(undefined);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        signIn(true);
        throw Error("Sign in with the room owner account.");
      }
      if(action==="approve" && review?.move && !preview && nextPurpose==="week"){
        const ready=await nextFilmReady().catch(()=>null);
        if(!ready && !window.confirm((ready===null?"Could not verify Play of the Week.":"No new Play of the Week ballot is approved.")+" Advance anyway? Cancel to review nominations.")){
          document.getElementById("advance-film")?.scrollIntoView();return;
        }
      }
      const response = await fetch("/api/genesis/week", {
        method: "PUT",
        signal: AbortSignal.timeout(125000),
        cache: "no-store",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + session.access_token,
        },
        body: JSON.stringify({
          action,
          purpose: nextPurpose,
          options: edits,
          revision: action === "approve" ? review?.revision : undefined,
        }),
      });
      const result = await response.json().catch(() => ({
        error:
          "Couldn’t read the server response. Recheck the week before retrying.",
      }));
      if (
        action === "postAdvance" &&
        waiting &&
        (response.status >= 500 || response.status === 429)
      ) {
        setRetry(true);
        return;
      }
      if (response.status === 401) signIn(true);
      if (!response.ok)
        throw Error(result.error || "Check the room and try again.");
      if (action === "postAdvance" && result.waiting && !preview) {
        setWaiting(result);
        return;
      }
      focusResult = true;
      setWaiting(undefined);
      if (
        result.preview !== preview ||
        (result.purpose ?? "week") !== nextPurpose
      )
        throw Error("Environment changed. Reload before continuing.");
      if (action === "approve" && result.approved) {
        advanceCount((n) => n + 1);
        show(undefined);
        done(result);
        void onSaved?.();
        return;
      }
      if (!result.revision)
        throw Error("Couldn’t verify the response. Prepare again.");
      checkTime(Date.now());
      show(result);
      change(defaults(result));
    } catch (e) {
      if (
        action === "postAdvance" &&
        waiting &&
        (e instanceof TypeError ||
          (e instanceof Error && e.name === "TimeoutError"))
      ) {
        setRetry(true);
        return;
      }
      focusResult = true;
      setWaiting(undefined);
      show(undefined);
      warn(
        e instanceof Error && e.name === "TimeoutError"
          ? "Check timed out. Refresh the week to verify what was saved before retrying."
          : e instanceof Error && !(e instanceof TypeError)
            ? e.message
            : "Connection interrupted. Prepare again to confirm the current state.",
      );
    } finally {
      inFlight.current = false;
      wait(false);
      setPublishing(false);
      if (focusResult)
        requestAnimationFrame(() =>
          document
            .getElementById("week-result")
            ?.scrollIntoView({ block: "start" }),
        );
    }
  }
  function edit(next: Options) {
    checkTime(Date.now());
    verify(false);
    change({ ...options, ...next });
  }
  function line(
    key: string,
    values: Partial<NonNullable<Options["lines"]>[number]>,
  ) {
    edit({
      lines: options.lines?.map((l) =>
        l.key === key ? { ...l, ...values } : l,
      ),
    });
  }
  return (
    <section
      id="prepare"
      className="wp-panel"
      aria-label="Week preparation"
      aria-busy={busy}
    >
      {!preview && (
        <PreAdvancePanel
          key={runCount}
          busy={busy || syncing}
          onBusy={(v) => {
            setSyncing(v);
            if (v) {
              setWaiting(undefined);
              show(undefined);
              done(undefined);
              verify(false);
            }
          }}
        />
      )}
      <div className="wp-launch">
        <div className="wp-task">
          <div className="wp-tag">
            {preview ? "Preview" : "Step 2"} · After the console advance
          </div>
          <h2>Week opener</h2>
          <p>
            {preview
              ? "Review the synced week in preview."
              : "Run this as soon as you advance on the console. We’ll watch for the new week and prepare the RTA post, recap and PvP lines. You approve before anything posts."}
          </p>
          <button
            id="post-advance"
            className="wp-main wp-check"
            type="button"
            disabled={busy || syncing}
            onClick={() =>
              void run(preview ? "prepare" : "postAdvance", {}, "week")
            }
          >
            {publishing && !linesOnly
              ? "Publishing…"
              : busy && !linesOnly
                ? "Checking week…"
                : "Post Advance Check"}
          </button>
        </div>
        <div className="wp-task">
          <div className="wp-tag">{mode} · Current week</div>
          <h2>PvP matchups</h2>
          <p>
            Review lines before creating Discord threads. The week and check-ins
            stay unchanged.
          </p>
          <button
            id="lines"
            className="wp-main"
            disabled={busy || syncing}
            onClick={() => run("prepare", {}, "lines")}
          >
            {busy && linesOnly
              ? "Checking matchups…"
              : "Review current PvP lines"}
          </button>
        </div>
      </div>
      {waiting && (
        <div id="week-result" className="wp-check wp-waiting">
          <div className="wp-tag" role="status">
            {busy ? "Checking Dynasty…" : "Waiting for Dynasty sync"} · No
            changes or Discord posts
          </div>
          {retry && (
            <p role="alert">
              Couldn’t reach Dynasty. Showing the last successful check.
              Retrying in one minute.
            </p>
          )}
          <h3>
            {waiting.next
              ? "Waiting for " + waiting.next
              : "End of regular season"}{" "}
            · Dynasty still shows {waiting.from}
          </h3>
          <p>
            Last Dynasty sync {stamp(waiting.syncedAt)} · Checked{" "}
            {stamp(waiting.checkedAt)}
          </p>
          <p>
            Keep this tab open and visible. We’ll check every minute and show
            the review when the week changes. Don’t advance the console again.
          </p>
          {waiting.missing.length > 0 && (
            <p>
              {waiting.from} games without a Dynasty final ·{" "}
              {waiting.missing.join(", ")}
            </p>
          )}
          {waiting.next && (
            <>
              <h4>{waiting.next} · Projected PvP lines</h4>
              <p>
                From the season schedule. Matchups and lines will be rechecked
                before approval.
              </p>
              {waiting.issues > 0 && (
                <p>Some matchups need verification. Projections are on hold.</p>
              )}
              {!waiting.matchups.length && (
                <p>No upcoming PvP games identified yet.</p>
              )}
              {waiting.matchups.map((g) => (
                <div key={g.away + "-" + g.home} className="wp-row">
                  <b>
                    {g.away} at {g.home}
                  </b>
                  <span>{g.line || "Line pending"}</span>
                </div>
              ))}
              {waiting.cpu.length > 0 && (
                <details>
                  <summary>View {waiting.cpu.length} CPU matchups</summary>
                  {waiting.cpu.map((g) => (
                    <p key={g}>{g}</p>
                  ))}
                </details>
              )}
            </>
          )}
          <div className="wp-controls">
            <button
              type="button"
              disabled={busy || syncing}
              className="wp-main"
              onClick={() => void run("postAdvance", {}, "week")}
            >
              Check now
            </button>
            <button
              type="button"
              disabled={busy || syncing}
              onClick={() => setWaiting(undefined)}
            >
              Stop watching
            </button>
            <button
              type="button"
              disabled={busy || syncing}
              onClick={() => void run("prepare", {}, "week")}
            >
              Review current {waiting.from}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p id="week-result" className="wp-alert" role="alert">
          {error}{" "}
          {login && <Link href="/login?redirect=/commissioner">Sign in →</Link>}
        </p>
      )}
      {receipt && (
        <div id="week-result" className="wp-receipt" role="status">
          <strong>
            {receipt.label} ·{" "}
            {preview ? "Saved to preview" : "Approved changes applied"}
          </strong>
          <p>
            {receipt.advanced ? "RTA week opened." : "RTA week unchanged."}{" "}
            {receipt.prompt
              ? preview
                ? "Check-in drafted."
                : "Check-in posted in #advance-time."
              : "Check-in skipped."}{" "}
            {receipt.reports > 0 && (
              <>
                {receipt.reports} text{" "}
                {receipt.reports === 1 ? "post" : "posts"} in
                #weekly-preview.{" "}
              </>
            )}
            {receipt.threads.length} PvP{" "}
            {receipt.threads.length === 1 ? "thread" : "threads"}{" "}
            {preview ? "drafted" : "posted"}.
          </p>
          {receipt.threads.map((t) => (
            <div key={t}>{t}</div>
          ))}
          {!preview && receipt.threads.length > 0 && (
            <Link href="/#picks">View posted lines →</Link>
          )}
          {preview && (
            <p>
              Live RTA and Discord are unchanged.{" "}
              <Link href="/sportsbook">View sportsbook →</Link>
            </p>
          )}
        </div>
      )}
      {review && (
        <fieldset
          id="week-result"
          disabled={busy || syncing}
          className="wp-body"
        >
          <div className="wp-row">
            <h3>
              {linesOnly ? (
                review.label + " · PvP review"
              ) : (
                <>
                  RTA {review.from} <span>→</span> Game {review.label}
                </>
              )}
            </h3>
            <small>
              {review.year} · Synced {stamp(review.syncedAt)}
            </small>
          </div>
          <div className="wp-controls">
            <b role="status">
              {review.label} · {review.count} new{" "}
              {review.count === 1 ? "line" : "lines"} ·{" "}
              {review.check.include
                ? "RTA post selected"
                : "No RTA post selected"}
            </b>
            <button
              type="button"
              onClick={() =>
                document.getElementById("week-games")?.scrollIntoView()
              }
            >
              Review lines ↓
            </button>
            <button
              type="button"
              onClick={() =>
                document.getElementById("week-approval")?.scrollIntoView()
              }
            >
              Approval ↓
            </button>
          </div>
          {schedule && (
            <AdvancePlanFields
              key={review.revision}
              input={options}
              edit={edit}
              error={schedule.error}
              window={schedule.window}
              dirty={!!dirty}
              update={() => void run("prepare", options)}
            />
          )}
          {review.previous && <PriorWeek previous={review.previous} />}
          {linesOnly ? (
            <p>
              {review.games.length} PvP matchups · {review.count} selected.
              Games already posted or final are skipped.
            </p>
          ) : (
            <>
              {" "}
              <p>
                {review.move
                  ? "Open " +
                    review.label +
                    " in " +
                    mode.toLowerCase() +
                    " RTA and start a fresh check-in."
                  : "Keep the current check-ins."}{" "}
                This never advances the console.
              </p>
              <p>
                {review.verified}/{review.total} coaches matched ·{" "}
                {review.ready} ready via game or RTA · {review.games.length} PvP
                · {review.cpu.length} CPU · {review.byes.length} byes
              </p>
              <p>
                Dynasty ratings · {review.ratingCount}/{review.total} teams
                verified for this review.{" "}
                {review.ratingCount < review.total
                  ? "Saved ratings fill any gaps."
                  : ""}
              </p>
              {review.holds.length > 0 && (
                <p>Coach holds · {review.holds.join(", ")}</p>
              )}
            </>
          )}
          {!dirty && review.blockers.length > 0 && (
            <div className="wp-alert" role="alert">
              <strong>Review required</strong>
              {review.blockers.map((b, i) => (
                <p key={i}>{b}</p>
              ))}
            </div>
          )}
          {!linesOnly && (
            <div className="wp-check">
              <div className="wp-tag">#advance-time · RTA</div>
              {review.check.seen ? (
                <p>
                  Already posted
                  {review.check.postedAt
                    ? " · " + stamp(review.check.postedAt)
                    : ""}
                  . Skipping this post.
                </p>
              ) : review.check.drafted ? (
                <p>Check-in already drafted in preview. Skipping this post.</p>
              ) : review.check.canPrompt ? (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!options.prompt}
                      onChange={(e) => edit({ prompt: e.target.checked })}
                    />
                    Post the advance plan with Ready and Extension buttons
                  </label>
                  <p>Check the channel for earlier posts. No @everyone ping.</p>
                  {options.prompt &&
                    (dirty ? (
                      <p>Update the review to see the revised post.</p>
                    ) : (
                      <pre>{review.check.text}</pre>
                    ))}
                </>
              ) : (
                <p>Check-in unavailable. Verify the Discord channel.</p>
              )}
            </div>
          )}
          {!preview && !linesOnly && options.prompt && (
            <div className="wp-check">
              <div className="wp-tag">#weekly-preview · League news</div>
              <label>
                <input
                  type="checkbox"
                  checked={options.coverage !== false}
                  onChange={(e) => edit({ coverage: e.target.checked })}
                />
                Publish the weekly preview as separate text
              </label>
              {options.coverage !== false && (
                <>
                  {review.check.recap && (
                    <label>
                      <input
                        type="checkbox"
                        checked={!!options.recap}
                        onChange={(e) => edit({ recap: e.target.checked })}
                      />
                      Include {review.check.recap.title}
                    </label>
                  )}
                  {dirty ? (
                    <p>Update the review to see the revised posts.</p>
                  ) : (
                    <>
                      {review.move &&
                        review.from !== "Preseason" &&
                        !review.check.recap && (
                          <p>No verified recap is available.</p>
                        )}
                      {review.check.posts.map((post, i) => (
                        <details className="wp-digest" key={i} open={i === 0}>
                          <summary>
                            Post {i + 1} of {review.check.posts.length} ·{" "}
                            {post.split("\n")[0].replace(/^#+ /, "")}
                          </summary>
                          <pre>{post}</pre>
                        </details>
                      ))}
                    </>
                  )}
                </>
              )}
            </div>
          )}
          <div className="wp-row">
            <h3 id="week-games">Head-to-head</h3>
            <small>Play credits · Away team first</small>
          </div>
          {review.games.length === 0 && <p>No confirmed PvPs this week.</p>}
          <div className="wp-grid">
            {review.games.map((g) => {
              const choice = options.lines?.find((l) => l.key === g.key);
              return (
                <article key={g.key} className="wp-game">
                  <div className="wp-tag">
                    {g.state?.startsWith("Final · ") ? (
                      <>
                        Final ·{" "}
                        <Scores final={g.state.slice("Final · ".length)} />
                      </>
                    ) : (
                      g.state || (choice?.include ? "New thread" : "Excluded")
                    )}
                  </div>
                  <h4>
                    <Matchup away={g.away} home={g.home} />
                  </h4>
                  {g.display && (
                    <strong className="wp-price">{g.display}</strong>
                  )}
                  {g.line && (
                    <p>
                      Moneyline {signed(g.line.awayML)} /{" "}
                      {signed(g.line.homeML)} · O/U {g.line.total}
                    </p>
                  )}
                  {g.draft && choice && (
                    <>
                      <label>
                        <input
                          type="checkbox"
                          checked={choice.include}
                          onChange={(e) =>
                            line(g.key, { include: e.target.checked })
                          }
                        />{" "}
                        Include line and Discord thread
                      </label>
                      {choice.include && (
                        <>
                          <div className="wp-controls">
                            <label>
                              Away spread{" "}
                              <input
                                type="number"
                                min={-100}
                                max={100}
                                step={0.5}
                                value={choice.spread ?? ""}
                                onChange={(e) =>
                                  line(g.key, {
                                    spread:
                                      e.target.value === ""
                                        ? undefined
                                        : Number(e.target.value),
                                  })
                                }
                              />
                            </label>
                            <label>
                              <input
                                type="checkbox"
                                checked={choice.neutral}
                                onChange={(e) =>
                                  line(g.key, {
                                    neutral: e.target.checked,
                                    spread: undefined,
                                  })
                                }
                              />{" "}
                              Neutral site
                            </label>
                          </div>
                          <small>
                            Model {signed(g.draft.model)} · Clear spread to
                            recalculate
                          </small>
                          <details>
                            <summary>Why this spread?</summary>
                            {g.draft.notes.map((note) => (
                              <p key={note}>{note}</p>
                            ))}
                          </details>
                          <details>
                            <summary>Discord draft and projection</summary>
                            <p>
                              {g.draft.mapped
                                ? "Tags Genesis, " +
                                  g.away +
                                  " and " +
                                  g.home +
                                  "."
                                : "Team roles unverified."}{" "}
                              Spread pick buttons included on live posts.
                            </p>
                            <pre>{g.draft.text}</pre>
                          </details>
                        </>
                      )}
                    </>
                  )}
                </article>
              );
            })}
          </div>
          {!linesOnly && (
            <details className="wp-cpu">
              <summary>
                CPU games and byes ({review.cpu.length + review.byes.length})
              </summary>
              {review.cpu.map((g, i) => (
                <p key={i}>
                  <FixtureNames game={g} />
                  {g.final && (
                    <>
                      {" "}
                      · Final <FixtureScore game={g} />
                    </>
                  )}
                </p>
              ))}
              {review.byes.map((t) => (
                <p key={t}>
                  <SchoolName name={t} player /> · Bye
                </p>
              ))}
            </details>
          )}
          <div className="wp-foot" id="week-approval">
            {schedule?.error ? (
              <>
                <p className="wp-required">{schedule.error}</p>
                <button
                  type="button"
                  className="wp-main"
                  onClick={() =>
                    document.getElementById("advance-plan")?.scrollIntoView()
                  }
                >
                  Set advance plan ↑
                </button>
              </>
            ) : dirty ? (
              <>
                <p>Update the review to recalculate your changes.</p>
                <button
                  className="wp-main"
                  onClick={() => run("prepare", options)}
                >
                  Update review
                </button>
              </>
            ) : review.blockers.length ? (
              <p>Resolve the checks above, then prepare again.</p>
            ) : !review.changes ? (
              <strong>
                {linesOnly
                  ? "No new threads selected. No lines will be posted."
                  : "Nothing to approve. No new posts or lines selected."}
              </strong>
            ) : (
              <>
                <strong>
                  {review.label} ·{" "}
                  {!linesOnly && (
                    <>
                      {review.move ? "Open week" : "Keep week"} ·{" "}
                      {review.check.include ? "1 RTA post" : "No check-in"}
                      {!!review.check.posts.length &&
                        " · " +
                          review.check.posts.length +
                          " news " +
                          (review.check.posts.length === 1
                            ? "post"
                            : "posts")}{" "}
                      ·{" "}
                    </>
                  )}
                  {review.count} new {review.count === 1 ? "line" : "lines"}
                </strong>
                <p>
                  {preview
                    ? "Approval saves only to the private preview. Nothing goes to live RTA or Discord."
                    : linesOnly
                      ? "Each selected matchup creates one Discord thread with pick buttons and tags Genesis and both schools. No weekly check-in will be sent."
                      : "Approval updates live RTA and sends the selected Discord posts. Each game tags Genesis and both schools."}
                </p>
                {review.move && !preview && !linesOnly && <p>Publishing closes weekly voting and opens the approved ballot. Ties wait for your decision.{review.check.coverage ? " The winning video will follow the weekly preview." : ""}</p>}
                {schedule?.window && (
                  <p>
                    Next advance ·{" "}
                    <strong>{formatAdvanceWindow(schedule.window)}</strong>
                  </p>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => verify(e.target.checked)}
                  />{" "}
                  {linesOnly
                    ? "I verified the selected lines and Discord threads."
                    : review.move && !preview
                      ? "I advanced on the console and verified the week, matchups and posts."
                      : "I verified the week, matchups and selected posts."}
                </label>
                <button
                  className="wp-main wp-check"
                  disabled={!verified}
                  onClick={() => run("approve", options)}
                >
                  {publishing
                    ? "Publishing…"
                    : preview
                      ? "Approve preview"
                      : linesOnly
                        ? "Confirm & Post to Discord"
                        : "Approve and publish"}
                </button>
              </>
            )}
          </div>
        </fieldset>
      )}
    </section>
  );
}
