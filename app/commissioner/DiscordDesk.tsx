"use client";
import { useEffect, useState } from "react";
import { browserSession } from "@/lib/supabaseClient";
import {
  gameDay,
  snowTime,
  day,
  titles,
  type EventRow,
  type Report,
  type Settings,
  type Kind,
} from "@/lib/discordActivity";
import "./discordDesk.css";
import { BotPanel } from "./BotPanel";

async function request(
  account: string,
  update?: { settings: Settings; revision: number; clear: boolean },
): Promise<Report> {
  const session = await browserSession();
  if (!session || session.user.id !== account)
    throw Error("Sign in again as commissioner.");
  const res = await fetch("/api/genesis/discord-activity", {
    method: update ? "PUT" : "GET",
    headers: {
      Authorization: "Bearer " + session.access_token,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    body: update ? JSON.stringify(update) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Unable to open Discord settings.");
  return data;
}
const date = (v: number) =>
  new Date(v).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
function Event({ e }: { e: EventRow }) {
  const msg = e.kind === "delete" || e.kind === "edit";
  return (
    <article className="ds-event">
      <div className="ds-line">
        <strong>{titles[e.kind]}</strong>
        <time dateTime={new Date(e.time).toISOString()}>{date(e.time)}</time>
      </div>
      <div className="ds-author">
        {e.name}
        {e.team && " · " + e.team}
        {msg && " · #gameday-chat"}
      </div>
      {e.kind === "join" && (
        <p>
          Discord account age at join ·{" "}
          {Math.max(
            0,
            Math.floor((e.time - snowTime(e.uid)) / day),
          ).toLocaleString()}{" "}
          days
        </p>
      )}
      {e.vacancy && <a href="#coaches">Review possible vacancy →</a>}
      {(e.before !== undefined || e.after !== undefined) && (
        <div className="ds-diff">
          {(
            [
              ["Before", e.before],
              ["After", e.after],
            ] as const
          ).map(
            ([label, value]) =>
              value !== undefined && (
                <div key={label}>
                  <small>{e.kind === "delete" ? "Last observed" : label}</small>
                  {e.kind === "avatar" &&
                  value.startsWith("https://cdn.discordapp.com/") ? (
                    <a href={value} target="_blank" rel="noreferrer">
                      <img
                        src={value}
                        alt={label + " avatar"}
                        width="68"
                        height="68"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        style={{ borderRadius: "50%" }}
                      />
                    </a>
                  ) : (
                    <span dir="auto">
                      {value ||
                        (e.kind === "avatar" ? "Default avatar" : "None")}
                    </span>
                  )}
                </div>
              ),
          )}
        </div>
      )}
      {msg && (
        <details>
          <summary>Discord IDs</summary>Member {e.uid} · Message {e.message}
        </details>
      )}
    </article>
  );
}
export default function DiscordDesk({ account }: { account: string }) {
  const [data, set] = useState<Report>(),
    [form, edit] = useState<Settings>(),
    [busy, wait] = useState(true),
    [error, fail] = useState(""),
    [note, tell] = useState(""),
    [q, search] = useState(""),
    [kind, filter] = useState(""),
    [limit, more] = useState(20);
  useEffect(() => {
    let live = true;
    request(account)
      .then((r) => {
        if (live) {
          set(r);
          edit(r.settings);
        }
      })
      .catch(() => {
        if (live) fail("Unable to load Discord settings.");
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
    };
  }, [account]);
  async function load(write = false, clear = false) {
    if (busy) return;
    if (
      clear &&
      !window.confirm(
        "Clear the commissioner's saved activity and start fresh? This can't be undone. Discord messages will stay untouched.",
      )
    )
      return;
    wait(true);
    fail("");
    tell("");
    try {
      const r = await request(
        account,
        write && data && form
          ? { settings: form, revision: data.revision, clear }
          : undefined,
      );
      set(r);
      edit(r.settings);
      tell(
        clear ? "Activity cleared." : write ? "Settings saved." : "Updated.",
      );
    } catch (e) {
      fail(e instanceof Error ? e.message : "Try again.");
    } finally {
      wait(false);
    }
  }
  if (!data || !form)
    return (
      <div className="wp-panel" role="status">
        {busy ? "Loading Discord settings…" : error}{" "}
        {!busy && <button onClick={() => load()}>Retry</button>}
      </div>
    );
  const dirty = JSON.stringify(form) !== JSON.stringify(data.settings);
  const events = data.events.filter(
    (e) =>
      (!kind || e.kind === kind) &&
      [titles[e.kind], e.uid, e.message, e.name, e.team, e.before, e.after]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const toggle = (k: Exclude<keyof Settings, "channel">, label: string) => (
    <label className="ds-toggle" key={k}>
      {label}
      <input
        disabled={busy}
        type="checkbox"
        role="switch"
        checked={form[k]}
        onChange={(e) => {
          edit({ ...form, [k]: e.target.checked });
          tell("");
        }}
      />
    </label>
  );
  return (
    <section className="ds-bot">
      <header className="ds-line">
        <div>
          <small>Genesis Bot · Commissioner only</small>
          <h2>Genesis Bot</h2>
        </div>
        <button
          disabled={busy}
          onClick={() => {
            if (
              !dirty ||
              window.confirm("Discard unsaved settings and refresh?")
            )
              load();
          }}
        >
          {busy ? "Working…" : "Refresh"}
        </button>
      </header>
      <p>
        {data.checked
          ? "Last saved check · " + date(data.checked)
          : "Waiting for the first check."}{" "}
        Checks run every minute. Unchanged checks are saved every five minutes.
      </p>
      {data.warnings.map((w) => (
        <p role="alert" key={w}>
          {w}
        </p>
      ))}
      {data.legacy && (
        <div className="ds-card">
          <h3>Still in Discord</h3>
          <p>{data.legacy.bots.join(" · ")}</p>
          <p>
            {!data.legacy.kick
              ? "Genesis Bot lacks Kick Members. A server administrator can remove these apps directly."
              : data.legacy.blocked
                ? "Check the remaining apps and role order in Discord."
                : "Genesis Bot has Kick Members and ranks above the listed bots."}
          </p>
        </div>
      )}
      <BotPanel account={account} channels={data.channels} />
      <div id="genesis-activity" className="ds-layout">
        <div>
          <div className="ds-card">
            <h3>Public announcements</h3>
            <p>
              Genesis Bot posts member updates in the channel below.
              Role updates have a separate switch.
            </p>
            {toggle("role", "Role updates")}
            {toggle("announce", "Publish member updates")}
            <div className="ds-sub">
              {toggle("join", "Welcome new members")}
              {toggle("leave", "Departures")}
              {toggle("nick", "Nickname changes")}
              {toggle("avatar", "Avatar changes")}
              {toggle("publicBan", "Announce bans")}
            </div>
            <p>
              Enabled member events go to the private log even when publishing
              is off. Public bans require Ban notices below and show only
              the account name. Reasons and moderator names stay private.
            </p>
            <label>
              Announcement channel
              <select
                disabled={busy}
                value={form.channel}
                onChange={(e) => {
                  edit({ ...form, channel: e.target.value });
                  tell("");
                }}
              >
                {!data.channels.some((c) => c.id === form.channel) && (
                  <option value={form.channel}>
                    {form.channel === gameDay
                      ? "#gameday-chat"
                      : "Current channel"}
                  </option>
                )}
                {data.channels.map((c) => (
                  <option value={c.id} key={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
            </label>
            {toggle("sound", "Allow notification sounds")}
            <h3>Private activity</h3>
            {toggle("edit", "Edited messages")}
            {toggle("delete", "Deleted messages")}
            {toggle("ban", "Ban notices")}
            <p>
              Message checks cover the latest 100 posts in #gameday-chat from
              the past 24 hours. Only previously seen member posts can be
              compared. Rapid changes may be missed. No DMs or file copies.
            </p>
            <button
              className="ds-save"
              disabled={busy || !dirty}
              onClick={() => load(true)}
            >
              Save settings
            </button>
            {error && <p role="alert">{error}</p>}
            <p role="status">{note || (dirty ? "Unsaved changes" : "")}</p>
          </div>
          {data.reviews.length > 0 && (
            <details className="ds-card">
              <summary>Coach checks ({data.reviews.length})</summary>
              <p>
                Check missing members and nicknames without a full school name.
                Abbreviations can trigger a match.
              </p>
              {data.reviews.map((v) => (
                <p key={v}>{v}</p>
              ))}
              <a href="#coaches">Manage coaches →</a>
            </details>
          )}
        </div>
        <div className="ds-card ds-log">
          <div className="ds-line">
            <h3>Activity log</h3>
            <span>{events.length} events</span>
          </div>
          <p>
            Private · Latest 200 events within seven days. Times show when
            Genesis detected each change.
          </p>
          <div className="ds-filters">
            <input
              aria-label="Search activity"
              type="search"
              value={q}
              placeholder="Search member, team or text"
              onChange={(e) => {
                search(e.target.value);
                more(20);
              }}
            />
            <select
              aria-label="Event type"
              value={kind}
              onChange={(e) => {
                filter(e.target.value);
                more(20);
              }}
            >
              <option value="">All events</option>
              {(Object.keys(titles) as Kind[]).map((k) => (
                <option key={k} value={k}>
                  {titles[k]}
                </option>
              ))}
            </select>
          </div>
          {events.slice(0, limit).map((e) => (
            <Event key={[e.time, e.uid, e.message, e.kind].join("-")} e={e} />
          ))}
          {!events.length && (
            <div className="ds-empty">
              <strong>
                {q || kind
                  ? "No matching activity"
                  : "No activity recorded yet"}
              </strong>
              <p>
                {q || kind
                  ? "Try another name or event type."
                  : "New activity will appear here after the first comparison."}
              </p>
            </div>
          )}
          {events.length > limit && (
            <button onClick={() => more(limit + 20)}>Show more</button>
          )}
          <div className="ds-clear">
            <button disabled={busy || dirty} onClick={() => load(true, true)}>
              Clear private history
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
