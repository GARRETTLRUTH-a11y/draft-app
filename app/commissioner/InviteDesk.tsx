"use client";
import { useEffect, useState } from "react";
import { JoinSettings } from "./JoinSettings";
import { TeamEligibility } from "./TeamEligibility";
import {
  defaultPrestigeCap,
  describeLimits,
  newCoachLimits,
  type TeamLimits,
} from "@/lib/teamLimits";
import { OnboardingPreview } from "./OnboardingPreview";
import { call, date, Schools } from "../onboarding/Shared";
import type { Contact } from "@/lib/contactFields";
import type { School } from "@/lib/onboardingTeams";

type Item = {
  id: string;
  cap: number;
  limits: TeamLimits;
  created: number;
  expires: number;
  recipient: string;
  replaceable?: boolean;
  state: string;
  reviewed: boolean;
  accepted?: { revision: number; at: number };
  name?: string;
  link?: string;
  team?: string;
  contact?: Contact;
  role: boolean;
  method: string;
};
type Result = {
  revision: number;
  defaults: { cap: number; limits: TeamLimits };
  year: number;
  items: Item[];
  notice: string;
};
type Pool = { synced: string; schools: School[] };
export function InviteDesk({
  account,
  room,
}: {
  account: string;
  room: string;
}) {
  const [limits, configure] = useState<TeamLimits>(newCoachLimits),
    [expanded, expand] = useState(false);
  const [walk, setWalk] = useState(false);
  const [desk, show] = useState<Result>(),
    [busy, wait] = useState(true),
    [note, tell] = useState(""),
    [error, fail] = useState("");
  const [target, enter] = useState(""),
    [cap, limit] = useState(defaultPrestigeCap),
    [instructions, write] = useState(""),
    [method, choose] = useState("search"),
    [pool, preview] = useState<Pool>();
  const [revision, setRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const saved = revision > 0 && !dirty;
  const ready = saved && (!pool || pool.schools.length > 0);
  const recipient = target.trim().replace(/^<@!?(\d+)>$/, "$1");
  const valid = /^[1-9]\d{15,20}$/.test(recipient);
  useEffect(() => {
    let live = true;
    call<Result>({ action: "list" }, account)
      .then((r) => {
        if (live) {
          show(r);
          setRevision(r.revision);
          configure(r.defaults.limits);
          limit(r.defaults.cap);
        }
      })
      .catch((e) => {
        if (live) fail(e.message);
      })
      .finally(() => {
        if (live) wait(false);
      });
    function refreshReview() {
      void call<Result>({ action: "list" }, account)
        .then((result) => {
          if (live) show(result);
        })
        .catch(() => {});
    }
    window.addEventListener("genesis-join-review", refreshReview);
    return () => {
      window.removeEventListener("genesis-join-review", refreshReview);
      live = false;
    };
  }, [account]);
  async function act(action: string, extra: object = {}) {
    wait(true);
    fail("");
    tell("");
    try {
      const body = {
        action,
        revision,
        cap,
        limits,
        recipient,
        method,
        instructions,
        ...extra,
      };
      if (action === "saveEligibility") {
        preview(undefined);
        const result = await call<Pool & { revision: number }>(
          { action, cap, limits, revision },
          account,
        );
        setRevision(result.revision);
        setDirty(false);
        preview(result);
        expand(true);
        return;
      }
      const result = await call<Result>(body, account);
      show(result);
      tell(result.notice);
      if (action === "create") {
        setRevision(result.revision);
        limit(result.defaults.cap);
        configure(result.defaults.limits);
        enter("");
        preview(undefined);
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : "Refresh to try again.");
    } finally {
      wait(false);
    }
  }
  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      tell("Private link copied.");
    } catch {
      window.prompt("Copy this private link", link);
    }
  }
  return (
    <div className="ob">
      <section className="ob-panel">
        <small>Commissioner Only · {desk?.year} Season</small>
        <div className="ob-row">
          <h2>Onboarding</h2>
          <button
            type="button"
            className="ob-try"
            disabled={!desk || busy}
            onClick={() => setWalk(true)}
          >
            Preview Onboarding →
          </button>
        </div>
        <JoinSettings account={account} />
        {walk && (
          <OnboardingPreview
            account={account}
            cap={cap}
            limits={limits}
            method={method}
            instructions={instructions}
            close={() => setWalk(false)}
          />
        )}
        <p>
          Invite one coach at a time. They’ll accept the current rules, complete
          Contacts and claim a school before gaining member access.
        </p>
        <TeamEligibility
          limits={limits}
          cap={cap}
          busy={busy || !desk}
          update={(next, stars) => {
            setDirty(true);
            configure(next);
            limit(stars);
            preview(undefined);
          }}
          saved={saved}
          apply={() => act("saveEligibility")}
          count={pool?.schools.length}
        />
        {pool && pool.schools.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => expand(!expanded)}
              aria-expanded={expanded}
            >
              {expanded ? "Hide Schools" : "Preview Eligible Teams"}
            </button>
            {expanded && (
              <div className="ob-preview">
                <Schools {...pool} busy={false} />
              </div>
            )}
          </>
        )}
        <label>
          Discord lock (optional)
          <input
            value={target}
            onChange={(e) => enter(e.target.value)}
            placeholder="Leave blank for email or Discord"
            autoComplete="off"
            maxLength={32}
          />
        </label>
        <p>
          {valid
            ? "Only this Discord account can use the invite."
            : recipient
              ? "Use Copy User ID in Discord with Developer Mode enabled, or paste a numeric mention."
              : "Leave blank to let the coach use email or Discord. The first account to accept the rules claims the link. Send it privately."}
        </p>
        <label>
          How They Join In College Football 27
          <select value={method} onChange={(e) => choose(e.target.value)}>
            <option value="invite">Commissioner Sends In-Game Invite</option>
            <option value="search">Search For Dynasty By Name</option>
          </select>
        </label>
        <label>
          Extra Instructions After Joining · Optional
          <textarea
            maxLength={700}
            rows={2}
            value={instructions}
            onChange={(e) => write(e.target.value)}
            placeholder="Where to confirm your request or how to set up your coach"
          />
        </label>
        <div className="ob-actions">
          <button
            className="ob-go"
            disabled={busy || !ready || (!!recipient && !valid)}
            onClick={() => act("create")}
          >
            {valid ? "Create Discord-Locked Link" : "Create Private Link"}
          </button>
          <button
            disabled={busy || !valid || !ready}
            onClick={() => {
              if (
                confirm(
                  "Send this Genesis invite by Discord DM to " +
                    recipient +
                    "?",
                )
              )
                void act("create", { send: true });
            }}
          >
            Send Discord Invite →
          </button>
        </div>
        <p>
          Single use · Expires in seven days or at season rollover. Copy the
          link for a new coach. Discord DMs require a shared server.
        </p>
      </section>
      <section className="ob-panel">
        <div className="ob-row">
          <h2>Invite Tracker</h2>
          <button disabled={busy} onClick={() => act("list")}>
            Refresh
          </button>
        </div>
        {busy && <p role="status">Checking invitations…</p>}
        {error && (
          <p className="ob-error" role="alert">
            {error}
          </p>
        )}
        {note && (
          <p className="ob-note" role="status">
            {note}
          </p>
        )}
        {desk && !desk.items.length && (
          <p>
            No invites yet. New invites and completed signups will appear here.
          </p>
        )}
        {desk?.items.map((i) => (
          <article key={i.id}>
            <div className="ob-row">
              <strong>
                {i.name || i.recipient || "Private Link · " + i.id.slice(-6)}
                {i.team ? " · " + i.team : ""}
              </strong>
              <b className="ob-status">
                {i.state === "Joined"
                  ? i.reviewed
                    ? "Joined · Reviewed"
                    : "Joined · New"
                  : i.state}
              </b>
            </div>
            <p>
              {date(i.created)} · {describeLimits(i.cap, i.limits)}{" "}
              {i.limits.excluded.length > 0 &&
                " · Excluded " + i.limits.excluded.join(", ")}
              {i.link && " · Expires " + date(i.expires)}
            </p>
            {i.accepted && (
              <p>
                Rules v{i.accepted.revision} accepted {date(i.accepted.at)} ·
                {i.recipient ? "Discord " + i.recipient : "Email account"}
              </p>
            )}
            {i.link && (
              <div className="ob-actions">
                <button onClick={() => copy(i.link!)}>Copy Invite Link</button>
                {i.replaceable && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "Revoke this unused Discord invite and create a new private link with the same team settings? The coach can sign in with email or Discord. You’ll need to send the new link.",
                        )
                      )
                        void act("replaceLocked", { id: i.id });
                    }}
                  >
                    Replace with private link
                  </button>
                )}
                <button
                  disabled={busy}
                  className="ob-danger"
                  onClick={() => {
                    if (confirm("Revoke this link and stop this signup?"))
                      void act("revoke", { id: i.id });
                  }}
                >
                  Revoke
                </button>
              </div>
            )}
            {i.contact && (
              <>
                <p>
                  {i.contact.discord || "No Discord username"} ·{" "}
                  {i.contact.zone} · {i.contact.platform} / {i.contact.tag}
                </p>
                {i.state === "Joined" ? (
                  <p>
                    {i.method === "invite"
                      ? "Send the in-game invite using the platform username above."
                      : "Check for their request to join the dynasty."}{" "}
                    <a href="#coaches">Check Discord Role Sync →</a>{" "}
                    {!i.role && (
                      <a href={room + "#team-roles"}>Manage Team Roles →</a>
                    )}
                  </p>
                ) : (
                  <p>
                    Ask the player to reopen the link to verify their
                    membership. If this persists, check the roster before adding
                    anyone manually.
                  </p>
                )}
              </>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}
