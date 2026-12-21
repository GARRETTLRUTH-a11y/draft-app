"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Team } from "@/components/hub/Sections";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { supabase } from "@/lib/supabaseClient";
import type { Change, CoachView, Portal } from "@/lib/coachPortal";

type Ask = (command: Change, prompt: string) => void;
const when = (s: string | number) =>
  new Date(s).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " ET";
const endpoint = "/api/genesis/coach";

export function CoachPortal() {
  const [inspect, setInspect] = useState<number | null>(null);
  return (
    <PortalScreen
      key={inspect ?? "me"}
      inspect={inspect}
      setInspect={setInspect}
    />
  );
}
function PortalScreen({
  inspect,
  setInspect,
}: {
  inspect: number | null;
  setInspect: (id: number | null) => void;
}) {
  const {
    result: d,
    login,
    error,
    refresh,
    busy,
  } = useCommissionerFeed<Portal>(
    inspect === null ? endpoint : `${endpoint}?view=${inspect}`,
  );
  const [confirm, ask] = useState<{
    command: Change;
    prompt: string;
    revision: string;
  } | null>(null);
  const [saving, save] = useState(false);
  const [notice, notify] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const active = d?.view?.board;
  useEffect(() => {
    if (confirm) dialog.current?.showModal();
    else dialog.current?.close();
  }, [confirm]);
  useEffect(() => {
    if (!active?.next || active.paused || confirm || saving || inspect !== null)
      return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30000);
    return () => clearInterval(timer);
  }, [active?.next, active?.paused, confirm, saving, refresh, inspect]);
  const revision = (command: Change) =>
    command.action === "grant" || command.action === "remove"
      ? d?.revision
      : d?.playRevision;
  const request: Ask = (command, prompt) => {
    const r = revision(command);
    if (r && !saving && !busy && inspect === null)
      ask({ command, prompt, revision: r });
  };
  async function submit() {
    if (!confirm || !d || saving || busy || inspect !== null) return;
    const { command, revision: r } = confirm;
    ask(null);
    save(true);
    notify("");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw Error("Please sign in again.");
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + session.access_token,
        },
        body: JSON.stringify({ ...command, revision: r }),
      });
      const payload = await response.json();
      if (!response.ok)
        throw Error(payload.error || "Could not save. Check the latest week.");
      notify(
        {
          ready: "RTA saved. Each coach counts once.",
          request: "Extension requested.",
          grant: "Coach access enabled.",
          remove: "Access removed.",
          pick: "Pick locked in.",
          select: "Draft pick recorded.",
        }[command.action],
      );
    } catch (e) {
      notify((e as Error).message);
    } finally {
      await refresh();
      save(false);
    }
  }
  const v = d?.view;
  const preview = (id: number | null) => {
    setInspect(id);
    window.scrollTo(0, 0);
  };
  return (
    <>
      <header className="gh-top">
        <div className="gh-wrap cp-top">
          <Link
            href="/"
            aria-label="Genesis Dynasty home"
            className="genesis-logo"
          />
          <div>
            {d?.owner && <Link href="/">Commissioner</Link>}
            {d && (
              <button
                onClick={async () => {
                  const { error } = await supabase.auth.signOut({
                    scope: "local",
                  });
                  if (!error) window.location.replace("/coach");
                  else notify("Sign-out failed. Please retry.");
                }}
              >
                Sign out
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="gh-wrap ops cp">
        <header className={"op-banner" + (v ? "" : " op-gate")}>
          <div className="gh-kicker">
            <i />
            {v ? v.season + " · " + v.label : "Genesis Dynasty"} · Preview
          </div>
          <h1>
            Coach <em>portal</em>
          </h1>
          {v ? (
            <>
              <div className="cp-school">
                <Team name={v.me.team} />
                <span>{v.me.name}</span>
              </div>
              <p>{v.me.game}</p>
            </>
          ) : (
            <p>Weekly check-in · Draft · Picks</p>
          )}
        </header>
        {!d ? (
          <section>
            <h2>
              {login
                ? "Coach sign-in"
                : error
                  ? "Access unavailable"
                  : "Checking access"}
            </h2>
            {login ? (
              <>
                <p>
                  Use Discord or the account you used for season check-in. Your
                  commissioner controls access to each team.
                </p>
                <Link className="op-primary" href="/login?redirect=/coach">
                  Sign in to Genesis →
                </Link>
              </>
            ) : error ? (
              <>
                <p role="alert">{error}</p>
                <button onClick={refresh}>Retry</button>{" "}
                <Link href="/coach">My portal</Link>
              </>
            ) : (
              <p>Looking up your season account…</p>
            )}
          </section>
        ) : (
          <>
            <div className="op-row op-sync">
              <span>
                {v?.syncedAt
                  ? "EA synced " + when(v.syncedAt)
                  : "Private preview"}{" "}
                · No live changes
              </span>
              <button disabled={busy || saving} onClick={() => void refresh()}>
                {busy ? "Checking…" : "Refresh ↻"}
              </button>
            </div>
            {d.previewing && (
              <div className="op-row op-alert">
                Coach view · Read only
                <button onClick={() => preview(null)}>
                  Return to access →
                </button>
              </div>
            )}
            {(notice || saving) && (
              <div className="op-note op-row" role="status">
                {saving ? "Saving to preview…" : notice}
                {!saving && (
                  <button aria-label="Dismiss" onClick={() => notify("")}>
                    ×
                  </button>
                )}
              </div>
            )}
            {d.staged && (
              <p className="op-alert">
                The commissioner is reviewing next season. Coach actions reopen
                when the current roster returns.
              </p>
            )}
            {v && (
              <fieldset
                className="op-body"
                disabled={saving || busy || d.previewing}
              >
                <div className="op-split">
                  <div>
                    <CheckIn
                      key={d.code + v.season + v.label}
                      v={v}
                      ask={request}
                    />
                    <Draft v={v} ask={request} />
                  </div>
                  <div>
                    <Picks v={v} ask={request} inspecting={d.previewing} />
                  </div>
                </div>
              </fieldset>
            )}
            {!d.previewing && (
              <>
                {d.owner && d.roster && (
                  <fieldset className="op-body" disabled={saving || busy}>
                    <Access d={d} ask={request} preview={preview} />
                  </fieldset>
                )}
                <Pairing d={d} />
              </>
            )}
          </>
        )}
        <dialog
          ref={dialog}
          onCancel={() => ask(null)}
          aria-label="Confirm preview change"
        >
          <div className="gh-kicker">Genesis · Private preview</div>
          <h2>Review change</h2>
          <p>{confirm?.prompt}</p>
          {confirm && revision(confirm.command) !== confirm.revision && (
            <p className="op-warn">
              The room changed. Cancel and review again.
            </p>
          )}
          <div className="op-row">
            <button onClick={() => ask(null)}>Cancel</button>
            <button
              className="op-primary"
              disabled={
                !confirm ||
                busy ||
                saving ||
                revision(confirm.command) !== confirm.revision
              }
              onClick={submit}
            >
              Confirm preview
            </button>
          </div>
        </dialog>
      </main>
    </>
  );
}

function Pairing({ d }: { d: Portal }) {
  const [copied, set] = useState(false);
  return (
    <section>
      <h2>{!d.owner && !d.view ? "Connect your team" : "Your account"}</h2>
      <p>
        {d.discord
          ? "Discord verified"
          : "Season account · Sign in with Discord for picks"}
      </p>
      {!d.view && (
        <p>
          {d.owner
            ? "To play as a coach too, assign your code to your team above."
            : "Share this code privately with your commissioner. Once they enable your team, tap Refresh."}
        </p>
      )}
      <div className="op-row op-inset">
        <code>{d.code}</code>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(d.code);
              set(true);
            } catch {
              set(false);
            }
          }}
        >
          {copied ? "Copied" : "Copy code"}
        </button>
      </div>
    </section>
  );
}

function Access({
  d,
  ask,
  preview,
}: {
  d: Portal;
  ask: Ask;
  preview: (id: number) => void;
}) {
  const rows = d.roster ?? [];
  const [id, setId] = useState(rows[0]?.player);
  const row = rows.find((p) => p.player === id) ?? rows[0];
  const [custom, setCode] = useState<string | null>(null);
  if (!row) return <section>No coaches found.</section>;
  const code = custom ?? row.suggestion ?? "";
  return (
    <section>
      <div className="op-row">
        <h2>Coach access</h2>
        <strong>
          {rows.filter((r) => r.active && !r.stale).length} / {rows.length}{" "}
          enabled
        </strong>
      </div>
      <p>
        Check the original RTA match or paste a coach’s code. Enabling a team
        only affects this preview.
      </p>
      <div className="op-fields">
        <label>
          Team
          <select
            value={row.player}
            onChange={(e) => {
              setId(Number(e.target.value));
              setCode(null);
            }}
          >
            {rows.map((p) => (
              <option key={p.player} value={p.player}>
                {p.team} · {p.name}
                {p.active
                  ? p.stale
                    ? " · Review"
                    : " · Enabled"
                  : p.suggestion
                    ? " · Matched"
                    : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          Coach code
          <input
            autoComplete="off"
            value={code}
            placeholder="Paste 20-character code"
            onChange={(e) =>
              setCode(e.target.value.replace(/\s/g, "").toUpperCase())
            }
          />
        </label>
      </div>
      <div className="op-row">
        <span>
          {row.stale
            ? "Roster changed · Access suspended"
            : row.active
              ? "Active · ends in " + row.active.slice(-5)
              : "Access off"}
        </span>
        {row.suggestion && (
          <button onClick={() => setCode(null)}>
            Use {row.discord ? "Discord + RTA" : "RTA"} match
          </button>
        )}
        <button onClick={() => setCode(d.code)}>Use my code</button>
      </div>
      <div className="op-row">
        <button
          className="op-primary"
          disabled={
            !row.team ||
            !/^[A-F0-9]{20}$/.test(code) ||
            (!row.stale && row.active === code)
          }
          onClick={() =>
            ask(
              { action: "grant", player: row.player, code },
              (row.active
                ? "Replace the current assignment and enable "
                : "Enable ") +
                row.name +
                " · " +
                row.team +
                " for the account ending in " +
                code.slice(-5) +
                "? Verify the coach code before proceeding.",
            )
          }
        >
          {row.active ? "Replace access" : "Enable coach"}
        </button>
        {!d.staged && (
          <button onClick={() => preview(row.player)}>View as coach →</button>
        )}
        {row.active && (
          <button
            className="op-warn"
            onClick={() =>
              ask(
                { action: "remove", player: row.player, code: "" },
                "Revoke preview access for " + row.team + "?",
              )
            }
          >
            Revoke access
          </button>
        )}
      </div>
    </section>
  );
}
type Screen = { v: CoachView; ask: Ask };
function CheckIn({ v, ask }: Screen) {
  const { me } = v;
  const [date, set] = useState(""),
    [reason, why] = useState("");
  const ext = me.ext;
  return (
    <section>
      <div className="op-row">
        <h2>Ready to advance</h2>
        <b className={me.ready ? "op-ok" : "op-warn"}>
          {me.ready ? "Ready" : "Waiting"}
        </b>
      </div>
      <div className="op-chips">
        <span>{me.rta ? "RTA ✓" : "RTA open"}</span>
        <span>
          {me.ea === null
            ? "EA unavailable"
            : me.ea
              ? "In game ✓"
              : "In game · Waiting"}
        </span>
      </div>
      {v.warning && <p className="op-warn">{v.warning}</p>}
      {me.issue && <p className="op-warn">{me.issue} · Commissioner review</p>}
      <p>
        {me.ready
          ? "You count once, even if you check in both ways."
          : "Check in here or mark ready in game."}
      </p>
      {!me.rta && (
        <button
          className="op-primary"
          onClick={() =>
            ask(
              { action: "ready" },
              "Mark " +
                me.team +
                " ready for " +
                v.label +
                "? " +
                (me.issue
                  ? "Your hold stays in review."
                  : "This check-in stays until the next week."),
            )
          }
        >
          Mark RTA ready
        </button>
      )}
      <div className="op-inset">
        <div className="op-row">
          <b>League check-ins</b>
          <strong>
            {v.ready} / {v.total}
          </strong>
        </div>
        <progress value={v.ready} max={v.total} aria-label="League check-ins" />
        <p>Advance window · {v.window}</p>
      </div>
      {ext && (
        <p>
          Extension {ext.status} · {ext.until ? when(ext.until) : ext.date}
        </p>
      )}
      {!me.ready && (!ext || ext.status === "denied") && (
        <details>
          <summary>Request an extension</summary>
          <label>
            Requested date (ET)
            <input
              type="date"
              value={date}
              onChange={(e) => set(e.target.value)}
              min={new Date().toLocaleDateString("sv-SE", {
                timeZone: "America/New_York",
              })}
            />
          </label>
          <label>
            Reason (optional)
            <input
              maxLength={180}
              value={reason}
              onChange={(e) => why(e.target.value)}
            />
          </label>
          <button
            disabled={!date}
            onClick={() =>
              ask(
                { action: "request", value: date, reason },
                "Request an extension through " +
                  date +
                  " for " +
                  me.team +
                  "?",
              )
            }
          >
            Submit request →
          </button>
        </details>
      )}
    </section>
  );
}
function Draft({ v, ask }: Screen) {
  const b = v.board;
  const [choice, set] = useState("");
  const [clock, tick] = useState(() => Date.now());
  useEffect(() => {
    if (!b.deadline) return;
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [b.deadline]);
  const left =
    b.deadline === null
      ? null
      : Math.max(0, Math.ceil((b.deadline - clock) / 1000));
  const count = b.turns.filter((t) => t.team).length;
  return (
    <section>
      <div className="op-row">
        <h2>Draft room</h2>
        <strong>
          {count} / {b.turns.length} picks
        </strong>
      </div>
      <p>{b.title}</p>
      {b.next && (
        <div className="op-inset">
          <div className="gh-kicker">
            {b.paused
              ? "Paused"
              : left === 0
                ? "Time expired"
                : b.mine
                  ? "Your pick"
                  : "On the clock"}
          </div>
          <h3>{b.next}</h3>
          {left !== null && (
            <p>
              {Math.floor(left / 60)}m {left % 60}s remaining
            </p>
          )}
          {b.canDraft && left !== 0 && (
            <>
              <label>
                Available school
                <select value={choice} onChange={(e) => set(e.target.value)}>
                  <option value="">Select a school</option>
                  {b.pool.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <button
                className="op-primary"
                disabled={!b.pool.includes(choice)}
                onClick={() =>
                  ask(
                    { action: "select", value: choice },
                    "Draft " + choice + " for " + v.me.name + "?",
                  )
                }
              >
                Draft school
              </button>
            </>
          )}
        </div>
      )}
      <details>
        <summary>{b.next ? "Draft order" : "Draft results"}</summary>
        {b.turns.map((p, i) => (
          <div key={i} className="op-row op-list">
            <span>
              {i + 1}. {p.name}
            </span>
            {p.team ? (
              <Team name={p.team} />
            ) : (
              <span>{p.name === b.next ? "Up next" : "Waiting"}</span>
            )}
          </div>
        ))}
      </details>
    </section>
  );
}
function Picks({ v, ask, inspecting }: Screen & { inspecting: boolean }) {
  const { book } = v;
  const [stake, bet] = useState("25");
  const amount = Number(stake);
  const valid =
    book.available !== null &&
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    amount <= book.available;
  const canBet =
    book.available !== null &&
    !v.paused &&
    book.lines.some((l) => l.status === "open" && !l.pick);
  return (
    <section>
      <div className="op-row">
        <h2>Genesis picks</h2>
        <span className="gh-kicker">Play money</span>
      </div>
      {book.available !== null ? (
        <div className="cp-bank op-inset">
          <div>
            <strong>${book.available}</strong>Available
          </div>
          <div>
            <strong>${book.pending}</strong>In play
          </div>
        </div>
      ) : (
        <p>
          {inspecting
            ? "Balances and tickets are private."
            : "Use a verified Discord account to access your spread balance."}
        </p>
      )}
      {v.paused && <p className="op-warn">Picks paused</p>}
      {!book.lines.length && <p>No lines posted for this week.</p>}
      {canBet && (
        <>
          <label>
            Stake per pick
            <input
              type="number"
              min={1}
              max={book.available ?? 0}
              value={stake}
              onChange={(e) => bet(e.target.value)}
              inputMode="numeric"
            />
          </label>
          {!valid && (
            <p className="op-warn">
              Enter a whole amount from your available balance.
            </p>
          )}
        </>
      )}
      {book.lines.map((line) => (
        <div key={line.key} className="op-list">
          <div className="op-row">
            <b>
              {line.away} at {line.home}
            </b>
            <span className={line.status === "open" ? "op-ok" : ""}>
              {line.status}
            </span>
          </div>
          <p>
            <strong>{line.display}</strong>
            {line.final
              ? " · Final " + line.final
              : line.kickoff
                ? " · " + when(line.kickoff)
                : ""}
          </p>
          {line.pick ? (
            <p className="op-ok">
              Your pick · {line[line.pick.side]}
              {line.pick.wager ? " · $" + line.pick.wager : ""}
              {line.winner
                ? " · " +
                  (line.winner === "push"
                    ? "Push"
                    : line.winner === line.pick.side
                      ? "Won"
                      : "Lost")
                : ""}
            </p>
          ) : (
            canBet &&
            line.status === "open" && (
              <div className="op-fields">
                {(["away", "home"] as const).map((side) => (
                  <button
                    key={side}
                    disabled={!valid}
                    className="cp-pick"
                    onClick={() =>
                      ask(
                        { action: "pick", game: line.key, side, stake: amount },
                        "Lock $" +
                          amount +
                          " on " +
                          line[side] +
                          " against the spread (" +
                          line.display +
                          ")? Picks cannot be changed.",
                      )
                    }
                  >
                    {line[side]}
                  </button>
                ))}
              </div>
            )
          )}
        </div>
      ))}
    </section>
  );
}
