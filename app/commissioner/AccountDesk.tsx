"use client";
import { useState, useEffect } from "react";
import { browserSession } from "@/lib/supabaseClient";
import type { Board, Repair } from "@/lib/accountManagement";
import { leagueOrigin } from "@/lib/leagueShare";
import "./accounts.css";

async function api<T>(account: string, input: object): Promise<T> {
  const session = await browserSession();
  if (!account || session?.user.id !== account)
    throw Error("Sign in again as league owner.");
  const response = await fetch("/api/genesis/accounts", {
    method: "POST",
    cache: "no-store",
    headers: {
      Authorization: "Bearer " + session.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });
  const result = await response.json();
  if (!response.ok)
    throw Error(result.error || "Refresh accounts and try again.");
  return result;
}
type Row = Board["rows"][number];
type Review = { kind: Repair; message: string; proof: string; next: string };
const titles = {
  move: "Change login",
  sync: "Connect Discord",
  unlink: "Disconnect bot",
};
const date = (time: string | number) =>
  new Date(time).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Refresh accounts before trying again.";
const help = leagueOrigin + "/account-help";
function Editor({
  row: r,
  account,
  done,
}: {
  row: Row;
  account: string;
  done: (note: string) => void;
}) {
  const [code, enter] = useState("");
  const [review, setReview] = useState<Review>();
  const [error, tell] = useState("");
  const [busy, wait] = useState(false);
  const [copied, copy] = useState("");
  async function repair(kind: Repair, apply = false) {
    wait(true);
    tell("");
    try {
      const payload = {
        kind,
        player: r.id,
        code: kind === "move" ? code.trim() : undefined,
      };
      if (apply && review) {
        const saved = await api<{ next: string }>(account, {
          ...payload,
          action: "apply",
          proof: review.proof,
        });
        done(r.name + " · Saved. " + saved.next);
      } else {
        const data = await api<Review>(account, {
          ...payload,
          action: "preview",
        });
        setReview({ ...data, kind });
      }
    } catch (e) {
      tell(errorText(e));
      setReview(undefined);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="ac-editor">
      <div className="ac-meta">
        <span>
          Login <b>{r.ref || "Unclaimed"}</b>
        </span>
        <span>
          Last sign-in <b>{r.last ? date(r.last) : "Unknown"}</b>
        </span>
        <span>
          Discord sign-in{" "}
          <b>{r.discord ? "@" + r.tag + " · " + r.discord : "None verified"}</b>
        </span>
        <span>
          Bot ID <b>{r.botId || "None"}</b>
        </span>
      </div>
      {r.locked ? (
        <p>{r.locked} · View only</p>
      ) : review ? (
        <section className="ac-review" role="region" aria-label="Review repair">
          <small>Review change</small>
          <h3>
            {r.name} · {r.team}
          </h3>
          <p>{review.message}</p>
          <p>{review.next}</p>
          <p>
            The team, coach record and season history stay in place. Past picks
            remain with the original Discord ID.
          </p>
          <div className="ac-line">
            <button
              className="ac-primary"
              disabled={busy}
              onClick={() => repair(review.kind, true)}
            >
              {busy ? "Saving…" : "Confirm change"}
            </button>
            <button disabled={busy} onClick={() => setReview(undefined)}>
              Cancel
            </button>
          </div>
        </section>
      ) : (
        <div className="ac-options">
          <section>
            <h3>Discord bot</h3>
            <p>
              {!r.ref
                ? "Assign a login first."
                : r.canSync
                  ? "Pair the bot with the verified Discord sign-in."
                  : r.bot
                    ? "Disconnect only if this is the wrong bot account."
                    : r.discord
                      ? "Review the conflicting bot link first."
                      : "Have the coach run /link in Discord and open the private link while signed in to Genesis."}
            </p>
            <div className="ac-line">
              {r.canSync && (
                <button disabled={busy} onClick={() => repair("sync")}>
                  Connect Discord
                </button>
              )}
              {r.bot && (
                <button disabled={busy} onClick={() => repair("unlink")}>
                  Disconnect bot
                </button>
              )}
            </div>
          </section>
          <section>
            <h3>{r.ref ? "Duplicate or wrong login?" : "Assign a login"}</h3>
            <p>
              Verify the coach privately. Have them sign in at{" "}
              <a href={help} target="_blank" rel="noreferrer">
                Account help
              </a>{" "}
              with the login to keep and send their 10-minute repair code.
            </p>
            <button
              className="ac-copy"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(help);
                  copy("Link copied");
                } catch {
                  copy(help);
                }
              }}
            >
              {copied || "Copy help link"}
            </button>
            <form
              className="ac-line"
              onSubmit={(e) => {
                e.preventDefault();
                repair("move");
              }}
            >
              <input
                value={code}
                required
                maxLength={80}
                autoComplete="off"
                aria-label="Coach repair code"
                spellCheck={false}
                placeholder="GEN-… repair code"
                onChange={(e) => enter(e.target.value)}
                disabled={busy}
              />
              <button disabled={busy || !code.trim()}>Review login</button>
            </form>
          </section>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function AccountDesk({ account }: { account: string }) {
  const [board, set] = useState<Board>();
  const [filter, filterBy] = useState("All coaches");
  const [search, find] = useState("");
  const [selected, choose] = useState<number>();
  const [error, tell] = useState("");
  const [notice, announce] = useState("");
  const [rev, bump] = useState(0);
  function refresh(message = "") {
    set(undefined);
    tell("");
    choose(undefined);
    announce(message);
    bump((n) => n + 1);
  }
  useEffect(() => {
    let live = true;
    api<Board>(account, { action: "list" })
      .then((data) => {
        if (live) set(data);
      })
      .catch((e) => {
        if (live) tell(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [account, rev]);
  const rows = board?.rows || [];
  const filters: Record<string, (r: Row) => boolean> = {
    "All coaches": () => true,
    "Bot linked": (r) => !!r.bot,
    "Needs review": (r) => !!r.problem,
  };
  const visible = rows
    .filter(
      (r) =>
        filters[filter](r) &&
        [
          r.name,
          r.team,
          r.masked,
          r.tag,
          r.bot,
          r.botId,
          r.discord,
          r.ref,
          ...r.methods,
        ]
          .join(" ")
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(!!b.problem) - Number(!!a.problem) ||
        a.name.localeCompare(b.name),
    );
  return (
    <section className="ac-desk" aria-label="Account management">
      <header>
        <div>
          <small>Genesis Dynasty · Owner only</small>
          <h2>Account management</h2>
        </div>
        <button onClick={() => refresh()}>Refresh</button>
      </header>
      <p role="status">{notice}</p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !board ? (
        <p role="status">Checking league accounts…</p>
      ) : (
        <>
          <div className="ac-toolbar">
            <div className="ac-line">
              {Object.entries(filters).map(([label, test]) => (
                <button
                  key={label}
                  aria-pressed={label === filter}
                  onClick={() => {
                    choose(undefined);
                    filterBy(label);
                  }}
                >
                  {label} <strong>{rows.filter(test).length}</strong>
                </button>
              ))}
            </div>
            <input
              type="search"
              aria-label="Search league accounts"
              value={search}
              placeholder="Coach, school or login"
              onChange={(e) => {
                choose(undefined);
                find(e.target.value);
              }}
            />
          </div>
          <p>
            Sign-in shows the methods on file. The Discord bot connects
            separately. Open a coach to review or repair a link.
          </p>
          <div className="ac-grid ac-head">
            <span>Coach / school</span>
            <span>Website sign-in</span>
            <span>Discord bot</span>
            <span>Status</span>
            <span />
          </div>
          {visible.map((r) => (
            <div key={r.id} className="ac-row">
              <button
                className="ac-grid"
                aria-expanded={selected === r.id}
                onClick={() => choose(selected === r.id ? undefined : r.id)}
              >
                <span>
                  <b>{r.name}</b>
                  <em>{r.team}</em>
                </span>
                <span>
                  <b>{r.methods.join(" + ") || "No login"}</b>
                  <em>{r.masked || "No email on file"}</em>
                </span>
                <span>{r.bot ? "@" + r.bot : "No bot link"}</span>
                <span>
                  <strong className={r.problem ? "ac-warn" : "ac-good"}>
                    {r.problem || "Linked"}
                  </strong>
                </span>
                <span aria-hidden="true">{selected === r.id ? "−" : "+"}</span>
              </button>
              {selected === r.id && (
                <Editor row={r} account={account} done={refresh} />
              )}
            </div>
          ))}
          {!visible.length && <p>No matching coaches.</p>}
          <details>
            <summary>Recent repairs</summary>
            {!board.history.length && <p>No repairs recorded yet.</p>}
            {board.history.map((e, i) => (
              <p key={i}>
                {date(e.time)} · {e.coach} / {e.team} · {titles[e.kind]}{" "}
                {e.from} {e.to ? "→ " + e.to : ""} · {e.status}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
