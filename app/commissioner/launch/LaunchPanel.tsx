"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import type { Launch } from "@/lib/launchReview";
import { callbackReceipt } from "@/lib/previewLogin";

const endpoint = "/api/genesis/launch";
const when = (stamp: string | number) =>
  new Date(stamp).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

export function LaunchPanel() {
  const {
    result: d,
    login,
    error,
    busy,
    refresh,
  } = useCommissionerFeed<Launch>(endpoint);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [receipt, setReceipt] = useState(0);
  useEffect(() => {
    let mounted = true;
    if (d)
      void supabase.auth.getSession().then(({ data }) => {
        try {
          const proof = JSON.parse(
            sessionStorage.getItem(callbackReceipt) || "null",
          );
          if (mounted)
            setReceipt(
              proof?.user === data.session?.user.id &&
                proof?.at > Date.now() - 3600000
                ? proof.at
                : 0,
            );
        } catch {
          /* Optional confirmation only. */
        }
      });
    return () => {
      mounted = false;
    };
  }, [d]);

  async function save(action: "backup" | "approve", players?: number[]) {
    if (!d || busy || saving) return;
    setSaving(true);
    setStatus("");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw Error();
      const response = await fetch(endpoint, {
        method: "PUT",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session.access_token,
        },
        body: JSON.stringify({ action, players, revision: d.revision }),
      });
      const body = await response.json();
      if (!response.ok || !body.verified) {
        setStatus(body.error || "Could not verify this change.");
        return;
      }
      setStatus(
        action === "backup"
          ? "Verified a private copy against the original room."
          : "Updated preview access for " + players?.length + " coaches.",
      );
    } catch {
      setStatus(
        "Could not verify this change. Check the latest roster before retrying.",
      );
    } finally {
      await refresh();
      setSaving(false);
    }
  }
  const locked = saving || busy;
  const backup = d?.backup,
    week = d?.week,
    rows = d?.rows ?? [];
  const count = (n: number) => n + " / " + rows.length;
  return (
    <>
      <Link className="cc-link" href="/commissioner">
        ← Commissioner
      </Link>
      <div className="lp-head">
        <div>
          <div className="gh-kicker">
            <i />
            Genesis Dynasty · Preview
          </div>
          <h1>
            Launch <em>prep</em>
          </h1>
        </div>
        {!login && (
          <button
            className="cc-btn"
            disabled={locked}
            onClick={() => {
              setStatus("");
              void refresh();
            }}
          >
            {busy ? "Checking…" : "Run checks ↻"}
          </button>
        )}
      </div>
      {login ? (
        <section>
          <p>Use the account that owns the Genesis season.</p>
          <Link className="gh-btn" href="/login?redirect=/commissioner/launch">
            Commissioner sign-in →
          </Link>
        </section>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : !d ? (
        <p role="status">
          Checking the original room, roster and private backup…
        </p>
      ) : (
        <>
          <p className="lp-note">
            Checked {when(d.checkedAt)} · No live posts or league changes.
            Preview approvals stay here.
          </p>
          <div className="cc-stats">
            {[
              [
                rows.filter((r) => r.mapping === "Original room").length,
                "Team roles",
              ],
              [rows.filter((r) => r.linked).length, "Discord accounts"],
              [
                rows.filter((r) => r.source === "Bot link").length,
                "Original bot links",
              ],
              [
                rows.filter((r) => r.approved && r.linked).length,
                "Preview approvals",
              ],
            ].map(([value, label]) => (
              <div key={label}>
                <b>{count(Number(value))}</b>
                {label}
              </div>
            ))}
          </div>
          <div className="lp-card lp-hold">
            <h2>
              {d.concerns.length
                ? "Before launch"
                : "Ready for commissioner review"}
            </h2>
            {!!d.concerns.length && (
              <ul>
                {d.concerns.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
            <p>
              Verify coach access and sign-in, then review the production
              settings between advances. This page cannot publish the site.
            </p>
          </div>
          <div className="lp-grid">
            <div className="lp-card">
              <h2>Weekly sync</h2>
              {week ? (
                <>
                  <strong>
                    {week.room} in RTA · {week.dynasty} in Dynasty
                  </strong>
                  <p>
                    {week.matched} coaches matched · EA source updated{" "}
                    {when(week.syncedAt)}
                  </p>
                </>
              ) : (
                <p>Could not compare weeks.</p>
              )}
              <Link href="/weekly-preview">Review both sources →</Link>
            </div>
            <div className="lp-card">
              <h2>Private backup</h2>
              {backup?.verified && backup.created ? (
                <>
                  <strong>Verified · {when(backup.created)}</strong>
                  <p>
                    {backup.draftPicks} draft picks · {backup.checkins}{" "}
                    check-ins · {backup.lines} lines · {backup.tickets} tickets
                    · {backup.balances} balances · {backup.results} results
                  </p>
                  <small>SHA-256 prefix · {backup.digest}</small>
                </>
              ) : (
                <p>The current original records need a verified copy.</p>
              )}
              <button
                className="cc-btn"
                disabled={locked}
                onClick={() => void save("backup")}
              >
                Save &amp; verify original data
              </button>
            </div>
            <div className="lp-card">
              <h2>Discord routing</h2>
              <strong>
                {d.bot
                  ? "Original bot and endpoint verified"
                  : "Original bot needs review"}
              </strong>
              <p>
                The launch check reads the app identity, channels and roles. The
                test server stays separate.
              </p>
              <Link href="/#discord">Open rehearsal →</Link>
            </div>
            <div className="lp-card">
              <h2>Sign-in check</h2>
              <strong>
                {receipt
                  ? "OAuth returned here at " + when(receipt)
                  : "Confirm Discord sign-in"}
              </strong>
              <p>
                In a private browser, sign in with Discord and confirm you
                return to the coach portal with the right team.
              </p>
              <Link href="/login?redirect=/coach">Open coach sign-in →</Link>
            </div>
          </div>
          <Roster
            key={d.revision}
            rows={rows}
            locked={locked}
            approve={(ids) => void save("approve", ids)}
          />
        </>
      )}
      <div role="status" aria-live="polite" className="lp-status">
        {saving ? "Verifying…" : status}
      </div>
    </>
  );
}
function Roster({
  rows,
  locked,
  approve,
}: {
  rows: Launch["rows"];
  locked: boolean;
  approve: (ids: number[]) => void;
}) {
  const [selected, select] = useState<number[]>([]);
  const [confirm, setConfirm] = useState(false);
  const eligible = rows.filter((r) => r.eligible);
  const sorted = [...rows].sort(
    (a, b) =>
      Number(a.linked) - Number(b.linked) || a.team.localeCompare(b.team),
  );
  return (
    <section className="lp-card">
      <h2>Coach access</h2>
      <p>
        A team role controls mentions. A Discord sign-in identifies a coach on
        the website. The original RTA bot requires its own /link record.
      </p>
      <p>
        To finish linking, use <strong>/link</strong> in the original league
        server and open its private link while signed into the account that
        claimed the team. Run checks again afterward.
      </p>
      <div className="lp-controls">
        <button
          disabled={locked || !eligible.length}
          className="cc-btn"
          onClick={() => {
            setConfirm(false);
            select(
              selected.length === eligible.length
                ? []
                : eligible.map((r) => r.player),
            );
          }}
        >
          {selected.length && selected.length === eligible.length
            ? "Clear selection"
            : "Select verified matches (" + eligible.length + ")"}
        </button>
        <Link href="/coach">Review individual access →</Link>
      </div>
      <div className="lp-list">
        {sorted.map((r) => (
          <label className="lp-row" key={r.player}>
            <input
              type="checkbox"
              disabled={!r.eligible || locked}
              checked={selected.includes(r.player)}
              onChange={(e) => {
                setConfirm(false);
                select(
                  e.target.checked
                    ? [...selected, r.player]
                    : selected.filter((n) => n !== r.player),
                );
              }}
            />
            <span>
              <strong>{r.team}</strong>
              <small>{r.name}</small>
            </span>
            <span>
              <small>Role</small>
              {r.mapping}
            </span>
            <span className={r.source !== "Bot link" ? "lp-warn" : ""}>
              <small>Discord</small>
              {r.source}
            </span>
            <span>
              <small>Preview</small>
              {r.access}
            </span>
          </label>
        ))}
      </div>
      {confirm && (
        <p>
          Grant preview access to{" "}
          {rows
            .filter((r) => selected.includes(r.player))
            .map((r) => r.team)
            .join(", ")}
          ? These coaches will be able to test check-ins and picks.
        </p>
      )}
      <div className="lp-controls">
        <button
          className="gh-btn"
          disabled={!selected.length || locked}
          onClick={() => {
            if (confirm) {
              setConfirm(false);
              approve(selected);
            } else setConfirm(true);
          }}
        >
          {confirm
            ? "Confirm preview access"
            : "Review selected (" + selected.length + ")"}
        </button>
        {confirm && (
          <button
            className="cc-btn"
            disabled={locked}
            onClick={() => setConfirm(false)}
          >
            Cancel
          </button>
        )}
      </div>
    </section>
  );
}
