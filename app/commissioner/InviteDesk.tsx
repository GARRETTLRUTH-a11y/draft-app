"use client";
import { useEffect, useState } from "react";
import { OnboardingPreview } from "./OnboardingPreview";
import { call, date, Schools } from "../onboarding/Shared";
import type { Contact } from "@/lib/contactFields";
import type { School } from "@/lib/onboardingTeams";

type Item = {
  id: string;
  cap: number;
  created: number;
  expires: number;
  recipient: string;
  state: string;
  accepted?: { revision: number; at: number };
  name?: string;
  link?: string;
  team?: string;
  contact?: Contact;
  role: boolean;
  method: string;
};
type Result = { year: number; items: Item[]; notice: string };
type Pool = { synced: string; schools: School[] };
export function InviteDesk({
  account,
  room,
}: {
  account: string;
  room: string;
}) {
  const [walk, setWalk] = useState(false);
  const [desk, show] = useState<Result>(),
    [busy, wait] = useState(true),
    [note, tell] = useState(""),
    [error, fail] = useState("");
  const [target, enter] = useState(""),
    [cap, limit] = useState(3.5),
    [instructions, write] = useState(""),
    [method, choose] = useState("search"),
    [pool, preview] = useState<Pool>();
  const recipient = target.trim().replace(/^<@!?(\d+)>$/, "$1");
  const valid = /^[1-9]\d{15,20}$/.test(recipient);
  useEffect(() => {
    let live = true;
    call<Result>({ action: "list" }, account)
      .then((r) => {
        if (live) show(r);
      })
      .catch((e) => {
        if (live) fail(e.message);
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
    };
  }, [account]);
  async function act(action: string, extra: object = {}) {
    wait(true);
    fail("");
    tell("");
    try {
      const body = { action, cap, recipient, method, instructions, ...extra };
      if (action === "preview") {
        preview(await call<Pool>({ ...body, recipient: "" }, account));
        return;
      }
      const result = await call<Result>(body, account);
      show(result);
      tell(result.notice);
      if (action === "create") {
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
        {walk && (
          <OnboardingPreview
            account={account}
            cap={cap}
            method={method}
            instructions={instructions}
            close={() => setWalk(false)}
          />
        )}
        <p>
          Invite one coach at a time. They’ll accept the current rules, complete
          Contacts and claim a school before gaining member access.
        </p>
        <div className="ob-grid">
          <label>
            Discord User ID Or Mention
            <input
              value={target}
              onChange={(e) => enter(e.target.value)}
              placeholder="Paste ID or @mention"
              autoComplete="off"
              maxLength={32}
            />
          </label>
          <label>
            Maximum Team Prestige
            <select
              disabled={busy}
              value={cap}
              onChange={(e) => {
                limit(Number(e.target.value));
                preview(undefined);
              }}
            >
              {Array.from({ length: 10 }, (_, i) => (i + 1) / 2).map((n) => (
                <option value={n} key={n}>
                  {n} ★ And Below
                </option>
              ))}
            </select>
          </label>
        </div>
        <p>
          {valid
            ? "Only this Discord account can use the invite."
            : recipient
              ? "Use Copy User ID in Discord with Developer Mode enabled, or paste a numeric mention."
              : "Add a Discord ID to lock the link to one person and enable direct delivery. A link without an ID belongs to the first Discord account to accept the rules. Share it privately."}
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
            disabled={busy || !valid}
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
          <button
            disabled={busy || (!!recipient && !valid)}
            onClick={() => act("create")}
          >
            Create Private Link
          </button>
          <button
            disabled={busy}
            onClick={() => (pool ? preview(undefined) : act("preview"))}
          >
            {pool ? "Hide Schools" : "Preview Eligible Teams"}
          </button>
        </div>
        {pool && (
          <div className="ob-preview">
            <Schools {...pool} busy={false} />
          </div>
        )}
        <p>
          Single use · Expires in seven days or at season rollover. Creating a
          private link sends no message.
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
              <b className="ob-status">{i.state}</b>
            </div>
            <p>
              {date(i.created)} · {i.cap} ★ Max{" "}
              {i.link && " · Expires " + date(i.expires)}
            </p>
            {i.accepted && (
              <p>
                Rules v{i.accepted.revision} accepted {date(i.accepted.at)} ·
                Discord {i.recipient}
              </p>
            )}
            {i.link && (
              <div className="ob-actions">
                <button onClick={() => copy(i.link!)}>Copy Invite Link</button>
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
                  {i.contact.discord} · {i.contact.zone} · {i.contact.platform}{" "}
                  / {i.contact.tag} · EA / {i.contact.dynastyName}
                </p>
                {i.state === "Joined" ? (
                  <p>
                    {i.method === "invite"
                      ? "Send the in-game invite using the IDs above."
                      : "Check for their request to join the dynasty."}{" "}
                    {i.role ? (
                      "Verify their Discord team role."
                    ) : (
                      <a href={room + "#team-roles"}>Map Discord Team Role →</a>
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
