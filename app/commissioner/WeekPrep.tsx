"use client";

import { PreAdvancePanel, PriorWeek } from "./PreAdvancePanel";
import {
  FixtureNames,
  FixtureScore,
  Matchup,
  SchoolName,
  Scores,
} from "@/components/School";
import Link from "next/link";
import { RecapPreview } from "@/components/hub/RecapPreview";
import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { WeekReview, Options, Purpose } from "@/lib/weekPrep";

type Receipt = {
  label: string;
  advanced: boolean;
  threads: string[];
  prompt: boolean;
  recap?: boolean;
};
const stamp = (s: string) =>
  new Date(s).toLocaleString("en-US", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
const signed = (n: number) => (n > 0 ? "+" + n : String(n));
const defaults = (r: WeekReview): Options => ({
  prompt: r.check.include,
  recap: r.check.recap ? r.check.withRecap : undefined,
  deadline: r.deadline,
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
  const [syncing, setSyncing] = useState(false);
  const [runCount, advanceCount] = useState(0);
  const [purpose, setPurpose] = useState<Purpose>("week");
  const linesOnly = purpose === "lines";
  const [review, show] = useState<WeekReview>();
  const [options, change] = useState<Options>({});
  const [verified, verify] = useState(false);
  const [receipt, done] = useState<Receipt>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [login, signIn] = useState(false);
  const dirty =
    review && JSON.stringify(options) !== JSON.stringify(defaults(review));
  const mode = preview ? "Preview" : "Live";
  async function run(
    action: "prepare" | "approve",
    edits: Options = {},
    nextPurpose: Purpose = purpose,
  ) {
    if (
      syncing ||
      busy ||
      (action === "approve" && (!verified || dirty || !review))
    )
      return;
    if (action === "prepare" && purpose !== nextPurpose) show(undefined);
    if (action === "prepare" && nextPurpose === "week" && !preview)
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
      const response = await fetch("/api/genesis/week", {
        method: "PUT",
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
      const result = await response.json();
      if (response.status === 401) signIn(true);
      if (!response.ok)
        throw Error(result.error || "Check the room and try again.");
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
      show(result);
      change(defaults(result));
    } catch (e) {
      show(undefined);
      warn(
        e instanceof Error && !(e instanceof TypeError)
          ? e.message
          : "Connection interrupted. Prepare again to confirm the current state.",
      );
    } finally {
      wait(false);
    }
  }
  function edit(next: Options) {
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
            Wait for Dynasty to show the new week, then review the RTA check-in
            post, SportsCenter recap and PvP lines together.
          </p>
          <button
            className="wp-main wp-check"
            type="button"
            disabled={busy || syncing}
            onClick={() => {
              if (
                window.confirm(
                  "Run Post Advance Check? Confirm that you’ve advanced on the console and Dynasty shows the new week. You’ll review the matchups and posts before publishing.",
                )
              )
                void run("prepare", {}, "week");
            }}
          >
            {busy && !linesOnly ? "Checking week…" : "Post Advance Check"}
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
              : "Generate & Post PvP Lines"}
          </button>
        </div>
      </div>
      {error && (
        <p className="wp-alert" role="alert">
          {error}{" "}
          {login && <Link href="/login?redirect=/commissioner">Sign in →</Link>}
        </p>
      )}
      {receipt && (
        <div className="wp-receipt" role="status">
          <strong>
            {receipt.label} ·{" "}
            {preview ? "Saved to preview" : "Approved changes applied"}
          </strong>
          <p>
            {receipt.advanced ? "RTA week opened." : "RTA week unchanged."}{" "}
            {receipt.prompt
              ? preview
                ? "Check-in drafted."
                : receipt.recap
                  ? "Check-in and SportsCenter posted together."
                  : "Check-in posted."
              : "Check-in skipped."}{" "}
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
        <fieldset disabled={busy || syncing} className="wp-body">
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
          {review.blockers.length > 0 && (
            <div className="wp-alert" role="alert">
              <strong>Review required</strong>
              {review.blockers.map((b, i) => (
                <p key={i}>{b}</p>
              ))}
            </div>
          )}
          {review.move && (
            <label className="wp-deadline">
              Next advance window (optional)
              <input
                value={options.deadline ?? ""}
                placeholder="e.g. Tuesday, 9–10 PM ET"
                maxLength={100}
                onChange={(e) => edit({ deadline: e.target.value })}
              />
            </label>
          )}
          {!linesOnly && (
            <div className="wp-check">
              <div className="wp-tag">Discord · Weekly check-in</div>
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
                    />{" "}
                    Include check-in with Ready and Extension buttons
                    {!preview && " and weekly headlines"}
                  </label>
                  <p>
                    No match in the last 25 messages. Verify the channel first.
                    No @everyone ping.
                  </p>
                  {options.prompt && <pre>{review.check.text}</pre>}
                  {options.prompt && review.check.recap && (
                    <>
                      <label>
                        <input
                          type="checkbox"
                          checked={!!options.recap}
                          onChange={(e) => edit({ recap: e.target.checked })}
                        />
                        Attach {review.check.recap.title}
                      </label>
                      {options.recap && (
                        <>
                          <p>
                            One message in the weekly check-in channel. The card
                            appears above the RTA buttons.
                          </p>
                          <RecapPreview card={review.check.recap} />
                        </>
                      )}
                    </>
                  )}
                  {options.prompt &&
                    !preview &&
                    review.move &&
                    review.from !== "Preseason" &&
                    !review.check.recap && (
                      <p>
                        No verified recap available. This check-in will go out
                        without the SportsCenter card.
                      </p>
                    )}
                </>
              ) : (
                <p>Check-in unavailable. Verify the Discord channel.</p>
              )}
            </div>
          )}
          <div className="wp-row">
            <h3>Head-to-head</h3>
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
          <div className="wp-foot">
            {dirty ? (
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
                      {review.check.withRecap
                        ? "1 check-in with SportsCenter"
                        : review.check.include
                          ? "1 check-in"
                          : "No check-in"}{" "}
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
                <label>
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => verify(e.target.checked)}
                  />{" "}
                  {linesOnly
                    ? "I verified the selected lines and Discord threads."
                    : "I verified the week, matchups and selected posts."}
                </label>
                <button
                  className="wp-main"
                  disabled={!verified}
                  onClick={() => run("approve", options)}
                >
                  {preview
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
