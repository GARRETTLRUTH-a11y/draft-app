"use client";
import { FixtureNames, FixtureScore, ScheduleKey } from "@/components/School";
import { LiveWeek } from "@/components/room/LiveWeek";
import type { LiveWeekInfo } from "@/lib/previewRoom";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { supabase } from "@/lib/supabaseClient";
import type { ConsoleData, Input } from "@/lib/roomConsole";
import { Team } from "@/components/hub/Sections";
import { DraftRoom } from "./DraftRoom";
import { Lines } from "./Lines";
import { Bot } from "./Bot";
export type Data = ConsoleData & { paused: boolean; live: LiveWeekInfo };
export type Props = { d: Data; run: (input: Input, prompt?: string) => void };
export const when = (s: string) =>
  new Date(s).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  }) + " ET";
const endpoint = "/api/genesis/room";
const tabs = {
  weekly: "Weekly",
  lines: "Betting",
  discord: "Discord",
  draft: "Draft",
};
type Tab = keyof typeof tabs;
export async function submit(d: Data, input: Input) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in as the room owner.");
  const res = await fetch(endpoint, {
    method: "PUT",
    headers: {
      authorization: "Bearer " + session.access_token,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ...input, revision: d.revision }),
  });
  const data = await res.json();
  if (!res.ok)
    throw Error(
      data.error || "Unable to confirm. Refresh before trying again.",
    );
  return data;
}
export function Room() {
  const { result, login, error, busy, refresh, replace } =
    useCommissionerFeed<Data>(endpoint);
  const [tab, go] = useState<Tab>("weekly");
  const [pending, ask] = useState<{
    input: Input;
    prompt: string;
    revision: string;
  } | null>(null);
  const [saving, save] = useState(false);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4200);
    return () => clearTimeout(timer);
  }, [notice]);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const change = () => {
      const key = window.location.hash.slice(1);
      go(
        Object.hasOwn(tabs, key)
          ? (key as Tab)
          : key === "picks"
            ? "lines"
            : "weekly",
      );
      setNotice("");
      setProblem("");
      ask(null);
    };
    change();
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    if (pending) dialog.current?.showModal();
    else dialog.current?.close();
  }, [pending]);
  async function send(d: Data, input: Input) {
    if (saving || busy) return;
    save(true);
    setNotice("");
    setProblem("");
    try {
      const next: Data = await submit(d, input);
      replace(next);
      if (input.action === "switchSeason") {
        window.location.hash = "weekly";
        window.scrollTo(0, 0);
      }
      setNotice(
        (
          {
            advance:
              next.label +
              " opened in preview. Check-ins and extensions reset.",
            ready: "RTA check-in saved.",
            discordReady: "Discord check-in saved to preview.",
            stageRoster: "Preseason roster created in preview.",
            reset: "Preview restored from the original room.",
            open: "Line confirmed. Preview thread created.",
            openAll: "Lines confirmed. Preview threads created.",
            final: "Result graded. Preview balances updated.",
            queue: "Added to the unsent outbox.",
          } as Record<string, string>
        )[input.action] || "Saved in preview.",
      );
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      save(false);
    }
  }
  if (!result)
    return (
      <div className="ops">
        <Banner />
        <section>
          <h2>League access</h2>
          {login ? (
            <>
              <p>
                Use Discord or your season account. Coaches can check in and
                make picks. The room owner can manage league settings.
              </p>
              <Link
                className="op-primary"
                href={{
                  pathname: "/login",
                  query: { redirect: "/" + window.location.hash },
                }}
              >
                Open Genesis →
              </Link>
              <Link className="coach-entry" href="/coach">
                Coach portal →
              </Link>
            </>
          ) : error ? (
            <>
              <p role="alert">{error}</p>
              <button onClick={refresh}>Retry</button>
            </>
          ) : (
            <p role="status">Loading the season room and Dynasty data…</p>
          )}
        </section>
      </div>
    );
  const d = result;
  const run: Props["run"] = (input, prompt) =>
    prompt ? ask({ input, prompt, revision: d.revision }) : void send(d, input);
  const props = { d, run };
  return (
    <div className="ops">
      <Banner d={d} tab={tab} />
      <div className="op-row op-sync">
        <span>
          {d.syncedAt ? "EA synced " + when(d.syncedAt) : "RTA only"} · Live
          room {d.baseLabel}
        </span>
        <Link href="/coach">Coach access →</Link>
        <button
          disabled={busy || saving}
          onClick={() => {
            setNotice("");
            setProblem("");
            void refresh();
          }}
        >
          {busy ? "Checking…" : "Refresh ↻"}
        </button>
      </div>
      {!d.staging && (tab === "weekly" || tab === "discord") && (
        <LiveWeek
          key={d.live?.heading}
          live={d.live}
          game={d.syncedAt ? d.label : undefined}
        />
      )}
      {d.staging && (
        <div className="op-alert op-row">
          <span>
            Drafted season · Other reports still show the current league.
          </span>
          <button
            disabled={saving || busy}
            onClick={() => run({ action: "switchSeason" })}
          >
            Return to current season →
          </button>
        </div>
      )}
      <nav className="op-tabs" aria-label="Season room">
        {(Object.keys(tabs) as Tab[]).map((k) => (
          <a
            key={k}
            href={"#" + k}
            aria-current={k === tab ? "page" : undefined}
          >
            {tabs[k]}
          </a>
        ))}
      </nav>
      {(notice || problem || saving) && (
        <div
          className={"op-note op-row " + (problem ? "op-warn" : "")}
          role="status"
        >
          {saving ? "Saving to preview…" : problem || notice}
          {!saving && (
            <button
              onClick={() => {
                setProblem("");
                setNotice("");
              }}
              aria-label="Dismiss"
            >
              ×
            </button>
          )}
        </div>
      )}
      {d.warning && (
        <p className="op-warn">
          {d.warning} EA readiness is excluded. RTA stays available.
        </p>
      )}
      <fieldset key={d.season} disabled={busy || saving} className="op-body">
        {tab === "weekly" ? (
          <Weekly {...props} key={d.stage} />
        ) : tab === "draft" ? (
          d.staging ? (
            <section>
              <h2>Drafted roster</h2>
              <p>Return to the current season to edit the draft.</p>
              {d.coaches.map((c) => (
                <div className="op-row op-list" key={c.id}>
                  {c.name}
                  <Team name={c.team} />
                </div>
              ))}
            </section>
          ) : (
            <DraftRoom {...props} />
          )
        ) : tab === "lines" ? (
          <Lines {...props} key={d.stage} />
        ) : (
          <Bot {...props} key={d.stage} />
        )}
      </fieldset>
      <footer className="op-row">
        <span>Private preview · No live changes or Discord sends</span>
        <button
          disabled={saving || busy}
          onClick={() =>
            run(
              { action: "reset", confirm: true },
              d.staging
                ? "Reset the drafted preseason and its preview edits?"
                : "Discard all preview draft, check-in, advance, bot and betting edits for this season? The original room stays intact.",
            )
          }
        >
          Reset preview
        </button>
      </footer>
      <dialog ref={dialog} onCancel={() => ask(null)}>
        <div className="gh-kicker">Genesis · Preview only</div>
        <h2>Review change</h2>
        <p>{pending?.prompt}</p>
        {pending && pending.revision !== d.revision && (
          <p>Room changed. Cancel and review again.</p>
        )}
        <div className="op-row">
          <button onClick={() => ask(null)}>Cancel</button>
          <button
            className="op-primary"
            disabled={busy || saving || d.revision !== pending?.revision}
            onClick={() => {
              ask(null);
              if (pending) void send(d, pending.input);
            }}
          >
            Confirm preview
          </button>
        </div>
      </dialog>
    </div>
  );
}
function Banner({ d, tab = "weekly" }: { d?: Data; tab?: Tab }) {
  const titles = {
    draft: ["Draft", "room"],
    lines: ["Genesis", "lines"],
    discord: ["Discord", "bot"],
    weekly: [d?.season, d?.label],
  };
  return (
    <header className={"op-banner op-" + tab + (d ? "" : " op-gate")}>
      <div className="gh-kicker">
        <i />
        {d && tab !== "weekly"
          ? d.season + " · " + d.label
          : "Genesis Dynasty"}{" "}
        · Preview
      </div>
      <h1
        className={
          d && tab === "weekly" && d.label.length > 9 ? "op-long" : undefined
        }
      >
        {d ? (
          <>
            {titles[tab][0]} <em>{titles[tab][1]}</em>
          </>
        ) : (
          <>
            League <em>Hub</em>
          </>
        )}
      </h1>
      {d ? (
        <>
          <div className="op-metrics">
            <div>
              <b>
                {d.ready}/{d.coaches.length}
              </b>
              Ready
            </div>
            <div>
              <b>{d.remaining ?? "—"}</b>
              {d.remaining === 1 ? "Game left" : "Games left"}
            </div>
            <div>
              <b>{d.holds}</b>Review
            </div>
          </div>
          <progress
            value={d.ready}
            max={d.coaches.length || 1}
            aria-label="Coaches ready"
          />
        </>
      ) : (
        <p>Weekly check-in · Betting · Discord</p>
      )}
    </header>
  );
}
function Weekly({ d, run }: Props) {
  const [filter, show] = useState("All");
  const [query, search] = useState("");
  const [windowText, setWindow] = useState(
    d.window === "Not set" ? "" : d.window,
  );
  const [next, setNext] = useState("");
  const list = d.coaches.filter(
    (c) =>
      (filter === "All" ||
        (filter === "Ready"
          ? c.ready
          : filter === "Review"
            ? c.issue
            : !c.ready && !c.issue)) &&
      (c.team + " " + c.name)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const both = d.coaches.filter((c) => c.rta && c.ea).length;
  return (
    <>
      {d.stage > d.storedStage && (
        <div className="op-alert op-row">
          <span>
            In-game schedule · {d.label}. Review the weekly announcement.
          </span>
          <button
            onClick={() =>
              run(
                { action: "align" },
                "Align the preview room to " +
                  d.label +
                  " and prepare its opening announcement?",
              )
            }
          >
            Preview announcement →
          </button>
        </div>
      )}
      <div className="op-split">
        <section>
          <div className="op-row">
            <h2>Ready to advance</h2>
            <Link href="/weekly-preview">Weekly report →</Link>
          </div>
          <p>
            RTA or in-game ready counts once per coach. Check any holds before
            advancing.
          </p>
          <div className="op-chips">
            <span>
              RTA only · {d.coaches.filter((c) => c.rta && !c.ea).length}
            </span>
            <span>
              EA only · {d.coaches.filter((c) => !c.rta && c.ready).length}
            </span>
            <span>Both · {both}</span>
          </div>
          <div className="op-row op-tools">
            <input
              aria-label="Find coach or school"
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Coach or school"
            />
            <select
              aria-label="Filter check-ins"
              value={filter}
              onChange={(e) => show(e.target.value)}
            >
              {["All", "Waiting", "Review", "Ready"].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          {list.map((c) => (
            <Coach key={c.id} c={c} run={run} />
          ))}
          {!list.length && <p>No coaches in this group.</p>}
        </section>
        <aside>
          <section>
            <div className="gh-kicker">Commissioner</div>
            <h2>{d.staging ? "Advance test season" : "Week review"}</h2>
            <p className={d.canAdvance ? "op-ok" : "op-warn"}>
              {d.canAdvance
                ? "Ready for review"
                : d.coaches.length -
                  d.ready +
                  " unchecked · " +
                  d.holds +
                  (d.holds === 1 ? " hold · " : " holds · ") +
                  (d.remaining ?? "Unknown") +
                  (d.remaining === 1 ? " game left" : " games left")}
            </p>
            {!!d.unconfirmed && (
              <p>
                {d.unconfirmed}{" "}
                {d.unconfirmed === 1 ? "school needs" : "schools need"} a game
                or bye confirmed.
              </p>
            )}
            <p>
              {d.coaches
                .filter((c) => c.issue)
                .map((c) => c.team + " · " + c.issue)
                .join(" / ")}
            </p>
            <div className="op-inset">
              <small>Preview advance window</small>
              <strong>{d.window}</strong>
              <label>
                Change window
                <input
                  value={windowText}
                  onChange={(e) => setWindow(e.target.value)}
                  placeholder="Friday, 7–10 PM ET"
                  maxLength={150}
                />
              </label>
              <button
                onClick={() => run({ action: "window", value: windowText })}
              >
                Save in preview
              </button>
            </div>
            {d.staging && d.next && (
              <>
                <label>
                  Next advance window
                  <input
                    value={next}
                    onChange={(e) => setNext(e.target.value)}
                    placeholder="Optional time or game"
                    maxLength={150}
                  />
                </label>
                <button
                  className="op-primary"
                  onClick={() =>
                    run(
                      { action: "advance", confirm: true, value: next },
                      "Advance the preview to " +
                        d.next +
                        "? " +
                        (d.canAdvance
                          ? ""
                          : d.coaches.length -
                            d.ready +
                            " unchecked, " +
                            d.holds +
                            (d.holds === 1 ? " hold and " : " holds and ") +
                            (d.remaining ?? "unknown") +
                            (d.remaining === 1
                              ? " game outstanding. "
                              : " games outstanding. ")) +
                        "This locks old picks, clears check-ins and extensions, and drafts a Discord announcement. EA and the live room stay unchanged.",
                    )
                  }
                >
                  Advance to {d.next} →
                </button>
              </>
            )}
            {!d.staging && (
              <>
                <details>
                  <summary>Preview Discord check-in</summary>
                  <pre>{d.bot.nudge}</pre>
                </details>
                <p>
                  Use the Discord tab to rehearse a rollover on a temporary
                  copy. This leaves the current week in place.
                </p>
                <a href="#discord">Discord rehearsal →</a>
              </>
            )}
            {d.ahead > 0 && !d.syncedAt && (
              <button
                onClick={() =>
                  run(
                    { action: "weekReset" },
                    "Clear the preview week, deadline and check-in edits? The original room will be used until a game sync is available.",
                  )
                }
              >
                Reset preview week edits
              </button>
            )}
          </section>
          <section>
            <div className="op-row">
              <h2>Weekly slate</h2>
              <a href="#lines">Lines →</a>
            </div>
            <ScheduleKey />
            {d.games.map((g, i) => (
              <div className="op-list op-row" key={i}>
                <strong>
                  <FixtureNames game={g} />
                </strong>
                <small>{g.final ? <FixtureScore game={g} /> : g.kind}</small>
              </div>
            ))}
            {!d.games.length && <p>No verified fixtures for this week.</p>}
            <a href="#discord">Review Discord reminder →</a>
          </section>
        </aside>
      </div>
    </>
  );
}
function Coach({ c, run }: { c: Data["coaches"][number]; run: Props["run"] }) {
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const player = c.id;
  return (
    <details>
      <summary>
        <div>
          <Team name={c.team || c.name} />
          <p>
            {c.name} · {c.game}
          </p>
        </div>
        <div className="op-right">
          <b className={c.issue ? "op-warn" : c.ready ? "op-ok" : ""}>
            {c.issue || (c.ready ? "Ready" : "Waiting")}
          </b>
          <small>
            {[c.rta ? c.source : "", c.ea ? "EA" : ""]
              .filter(Boolean)
              .join(" + ") || "Check in"}
          </small>
        </div>
      </summary>
      <div className="op-inset">
        <p>
          RTA {c.rta ? "✓" : "—"} · EA{" "}
          {c.ea === null ? "unknown" : c.ea ? "✓" : "—"}
        </p>
        {!c.rta && (
          <button
            className="op-primary"
            onClick={() =>
              run(
                { action: "ready", player },
                "Mark " +
                  c.name +
                  " ready in the preview? A second check-in will not increase the count.",
              )
            }
          >
            Mark RTA ready
          </button>
        )}
        {c.ext && (
          <p>
            Extension {c.ext.status} ·{" "}
            {c.ext.until ? when(c.ext.until) : c.ext.date} {c.ext.reason}
          </p>
        )}
        {c.ext?.status === "pending" ? (
          <>
            <label>
              Grant until · local time
              <input
                type="datetime-local"
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
            </label>
            <div className="op-row">
              <button
                disabled={!until}
                onClick={() =>
                  run({
                    action: "grant",
                    player,
                    value: new Date(until).toISOString(),
                  })
                }
              >
                Grant extension
              </button>
              <button onClick={() => run({ action: "deny", player })}>
                Deny
              </button>
            </div>
          </>
        ) : c.ext?.status === "granted" ? (
          <button onClick={() => run({ action: "resolve", player })}>
            Release extension hold
          </button>
        ) : (
          !c.ready && (
            <>
              <label>
                Request through
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <input
                aria-label="Reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason (optional)"
                maxLength={180}
              />
              <button
                disabled={!date}
                onClick={() =>
                  run({ action: "request", player, value: date, reason })
                }
              >
                Request extension
              </button>
            </>
          )
        )}
      </div>
    </details>
  );
}
