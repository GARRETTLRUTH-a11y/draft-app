"use client";
import { useEffect, useState } from "react";
import type { GuideView } from "@/lib/joinGuide";
import { call, date } from "../onboarding/Shared";

export function JoinSettings({ account }: { account: string }) {
  const [open, expand] = useState(false),
    [guide, set] = useState<GuideView>(),
    [error, fail] = useState(""),
    [notice, tell] = useState(""),
    [saving, wait] = useState(false),
    [clear, remove] = useState(false);
  async function toggle() {
    fail("");
    tell("");
    remove(false);
    if (open) {
      expand(false);
      set(undefined);
      return;
    }
    wait(true);
    try {
      set(await call<GuideView>({ action: "guide" }, account));
      expand(true);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Retry opening the guide.");
    } finally {
      wait(false);
    }
  }
  async function save(form: HTMLFormElement) {
    if (!guide) return;
    const fields = new FormData(form);
    const password = fields.get("password");
    fail("");
    tell("");
    wait(true);
    try {
      const data = await call<GuideView>(
        {
          action: "saveGuide",
          version: guide.version,
          leagueId: fields.get("leagueId"),
          name: fields.get("dynasty"),
          description: fields.get("description"),
          discordUrl: fields.get("discordUrl"),
          ...(clear ? { password: "" } : password ? { password } : {}),
        },
        account,
      );
      set(data);
      remove(false);
      tell("Saved. Reopen Preview Onboarding to see the new instructions.");
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not save.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="ob-note">
      <div className="ob-row">
        <b>League ID, Name &amp; Password</b>
        <button
          disabled={saving}
          type="button"
          aria-expanded={open}
          onClick={toggle}
        >
          {open ? "Close Settings" : "Edit League Details"}
        </button>
      </div>
      {guide && open && (
        <form
          key={guide.version}
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void save(e.currentTarget);
          }}
        >
          <p>
            Coaches see these details after they accept the rules and claim a
            team. Enter the credentials for the in-game dynasty here. Changes
            apply to the welcome page only.
          </p>
          <fieldset disabled={saving} style={{ minWidth: 0 }}>
            <div className="ob-grid">
              <label>
                League ID (optional)
                <input
                  name="leagueId"
                  data-verbatim
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={100}
                  defaultValue={guide.leagueId || ""}
                  placeholder="In-game league ID"
                />
              </label>
              <label>
                League Name
                <input
                  data-verbatim
                  autoCapitalize="none"
                  spellCheck={false}
                  name="dynasty"
                  maxLength={100}
                  defaultValue={guide.name}
                  placeholder="Use Dynasty API Name"
                />
              </label>
              <label>
                League Password · {guide.protected ? "Saved" : "Not Set"}
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  autoCapitalize="none"
                  maxLength={128}
                  disabled={clear}
                  placeholder={
                    guide.protected ? "Leave Blank To Keep" : "Optional"
                  }
                />
              </label>
            </div>
            {guide.protected && (
              <label className="ob-agree">
                <input
                  type="checkbox"
                  checked={clear}
                  onChange={(e) => remove(e.target.checked)}
                />
                Remove Saved Password
              </label>
            )}
            <p>
              Only a verified coach who finishes signup can reveal the dynasty
              password. Keep it out of messages and instructions.
            </p>
            <label>
              Welcome Message &amp; Joining Instructions
              <textarea
                rows={4}
                name="description"
                maxLength={1500}
                defaultValue={guide.description}
                placeholder="Where to confirm the EA request, coach settings and who to contact for help"
              />
            </label>
            <label>
              Discord Server Invite · Optional
              <input
                type="url"
                name="discordUrl"
                autoCapitalize="none"
                defaultValue={guide.discordUrl}
                maxLength={200}
                placeholder="https://discord.gg/…"
              />
            </label>
            <button className="ob-go" type="submit">
              Save League Details
            </button>
          </fieldset>
        </form>
      )}
      {error && (
        <p className="ob-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

type Alert = {
  id: string;
  name: string;
  team: string;
  at: string;
  role: boolean;
  method: "search" | "invite";
};
export function JoinAlerts({ account }: { account: string }) {
  const [alerts, set] = useState<Alert[]>([]),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    let active = true,
      seq = 0;
    async function load() {
      if (document.hidden) return;
      const n = ++seq;
      try {
        const result = await call<{ alerts: Alert[] }>(
          { action: "alerts" },
          account,
        );
        if (active && seq === n) set(result.alerts);
      } catch {
        /* The Invite Tracker also shows outstanding signups. */
      }
    }
    void load();
    const timer = setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("genesis-join-review", load);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("genesis-join-review", load);
    };
  }, [account]);
  async function review(id: string) {
    wait(true);
    fail("");
    try {
      await call({ action: "review", id }, account);
      set((current) => current.filter((a) => a.id !== id));
      window.dispatchEvent(new Event("genesis-join-review"));
    } catch (e) {
      fail(
        e instanceof Error ? e.message : "Refresh the tracker and try again.",
      );
    } finally {
      wait(false);
    }
  }
  if (!alerts.length) return null;
  return (
    <div className="ob">
      <section className="ob-panel" aria-label="New coach notifications">
        <small>
          New Coach{alerts.length === 1 ? "" : "es"} · Awaiting Review
        </small>
        {alerts.map((a) => (
          <div key={a.id}>
            <h3>
              {a.name} Selected {a.team}
            </h3>
            <p>
              Joined the website {date(a.at)}.{" "}
              {a.method === "invite"
                ? "Send their EA invite."
                : "Check for their EA join request."}{" "}
              <a href="#coaches">Check Discord Role Sync →</a>
            </p>
            <div className="ob-actions">
              <a href="#onboarding" className="ob-link">
                Open Onboarding →
              </a>
              <button disabled={busy} onClick={() => review(a.id)}>
                Mark Reviewed
              </button>
            </div>
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}
