"use client";
import { useEffect, useState } from "react";
import { browserSession } from "@/lib/supabaseClient";
import {
  switches,
  kinds,
  type Toggle,
  type Options,
  type Desk,
  type Cases,
  type Snapshot,
} from "@/lib/botDesk";
import { server } from "@/lib/discordActivity";
import "./botPanel.css";
const tabs = [
  "Automation",
  "Game review",
  "Coaches",
  "Support",
  "Discipline",
] as const;
type Tab = (typeof tabs)[number];
type Props = { account: string; channels: { id: string; name: string }[] };
type Result = Partial<Desk> & { roster?: { id: string; label: string }[] };
const date = (n: number) =>
  new Date(n).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  }) + " ET";
async function api(
  user: string,
  section: string,
  body?: object
): Promise<Result> {
  const s = await browserSession();
  if (!s || s.user.id !== user) throw Error("Sign in again as commissioner.");
  const r = await fetch("/api/genesis/bot-desk?section=" + section, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + s.access_token,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Refresh to verify your changes.");
  return data;
}
export function BotPanel({ account, channels }: Props) {
  const [tab, choose] = useState<Tab>("Automation"),
    [desk, set] = useState<Desk>(),
    [form, edit] = useState<Options>(),
    [busy, wait] = useState(true),
    [error, fail] = useState(""),
    [notice, tell] = useState(""),
    [view, show] = useState<Snapshot>(),
    [viewAt, setViewAt] = useState(0),
    [cases, update] = useState<Cases>(),
    [roster, list] = useState<NonNullable<Result["roster"]>>([]),
    [who, select] = useState(""),
    [reason, write] = useState(""),
    [kind, pick] = useState<string>("Note"),
    [filter, search] = useState(""),
    [replies, draft] = useState<Record<string, string>>({});
  const dirty =
    !!form && JSON.stringify(form) !== JSON.stringify(desk?.options);
  async function open(target: Tab, body?: Record<string, unknown>) {
    wait(true);
    fail("");
    tell("");
    choose(target);
    try {
      const area =
        target === "Automation"
          ? "main"
          : target === "Coaches" || target === "Game review"
          ? "review"
          : "cases";
      const r = await api(account, area, body);
      if (r.options) {
        set((old) => ({ ...old, ...r } as Desk));
        edit(r.options);
        if (body) tell("Automation saved.");
        setViewAt(0);
      }
      if (r.snapshot) {
        show(r.snapshot);
        setViewAt(Date.now());
      }
      if (r.cases) {
        setViewAt(0);
        update(r.cases);
        if (r.roster) list(r.roster);
        if (body) {
          if (body.action === "log") write("");
          if (body.action === "reply")
            draft((x) => ({ ...x, [String(body.id)]: "" }));
          tell(
            body.action === "reply"
              ? "Saved. The reporter can read it in /report."
              : "Private history updated."
          );
        }
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : "Please retry.");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void open("Automation");
  }, [account]);
  const nav = (next: Tab) => {
    if (
      dirty &&
      next === "Automation" &&
      !window.confirm("Discard unsaved automation changes?")
    )
      return;
    if (dirty && next !== "Automation") {
      fail("Save or reset your settings before leaving Automation.");
      return;
    }
    if (
      next !== tab &&
      (next === "Game review" || next === "Coaches") &&
      view &&
      !error &&
      Date.now() - viewAt < 30000
    ) {
      tell("");
      choose(next);
      return;
    }
    void open(next);
  };
  if (!form || !desk)
    return (
      <div className="ds-card" role="status">
        {busy ? (
          "Loading Genesis Bot…"
        ) : (
          <>
            {error} <button onClick={() => nav("Automation")}>Retry</button>
          </>
        )}
      </div>
    );
  const toggle = (k: Toggle) => (
    <label className="ds-toggle" key={k}>
      {switches[k]}
      <input
        type="checkbox"
        role="switch"
        disabled={busy}
        checked={form[k]}
        onChange={(e) => {
          edit({ ...form, [k]: e.target.checked });
          tell("");
        }}
      />
    </label>
  );
  const number = (
    key: "threshold" | "recordMinimum" | "grace",
    label: string,
    min: number,
    max: number
  ) => (
    <label className="bot-field">
      {label}
      <input
        type="number"
        value={form[key]}
        min={min}
        max={max}
        onChange={(e) => edit({ ...form, [key]: Number(e.target.value) })}
      />
    </label>
  );
  const save = () => {
    if (
      ((form.nicknames && !desk.options.nicknames) ||
        (form.roles && !desk.options.roles) ||
        (form.nicknames && form.style !== desk.options.style)) &&
      !window.confirm(
        "Apply the selected nickname and team role repairs to verified coaches every ten minutes? Review Coaches before enabling."
      )
    )
      return;
    if (
      form.news &&
      (!desk.options.news || form.newsChannel !== desk.options.newsChannel) &&
      !window.confirm(
        "Publish future qualifying finals to #" +
          channels.find((c) => c.id === form.newsChannel)?.name +
          "?"
      )
    )
      return;
    void open("Automation", {
      action: "save",
      options: form,
      version: desk.version,
    });
  };
  return (
    <div className="bp">
      <div className="bp-nav">
        {tabs.map((x) => (
          <button
            key={x}
            aria-pressed={tab === x}
            disabled={busy}
            onClick={() => nav(x)}
          >
            {x}
          </button>
        ))}
        <button
          onClick={() =>
            document
              .getElementById("genesis-activity")
              ?.scrollIntoView({ behavior: "smooth" })
          }
        >
          Activity ↓
        </button>
      </div>
      <div className="bp-links">
        <a href="#operations">Operations & alerts</a>
        <a href="#rta">Advance & reminders</a>
        <a href="#pvp-status">PvP rulings</a>
        <a href="#rules">Rulebook</a>
        <a href="/film-vault?manage=1">Film Room</a>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="ds-line bp-meta">
        <span role="status">
          {busy
            ? "Checking Genesis…"
            : dirty
            ? "Unsaved automation settings"
            : notice || "Commissioner only"}
        </span>
        {tab !== "Automation" && (
          <button disabled={busy} onClick={() => nav(tab)}>
            Refresh {tab.toLowerCase()}
          </button>
        )}
      </div>
      {tab === "Automation" && (
        <>
          <div className="bp-grid">
            <div className="ds-card">
              <small>01 · Daily overview</small>
              <h3>Morning briefing</h3>
              <p>
                Private summary of outstanding RTAs, open games, extension
                requests, tickets and roster checks.
              </p>
              {toggle("briefing")}
              <label>
                Delivery time · Eastern
                <select
                  value={form.hour * 60 + form.minute}
                  onChange={(e) =>
                    edit({
                      ...form,
                      hour: Math.floor(+e.target.value / 60),
                      minute: +e.target.value % 60,
                    })
                  }
                >
                  {Array.from({ length: 96 }, (_, i) => (
                    <option key={i} value={i * 15}>
                      {Math.floor(i / 4) % 12 || 12}:
                      {String((i % 4) * 15).padStart(2, "0")}{" "}
                      {i < 48 ? "AM" : "PM"}
                    </option>
                  ))}
                </select>
              </label>
              {toggle("evidence")}
              {number("grace", "Hours before follow-up", 6, 72)}
              <button onClick={() => nav("Game review")}>
                Preview my briefing →
              </button>
            </div>
            <div className="ds-card">
              <small>02 · League feed</small>
              <h3>Breaking news</h3>
              <p>
                One quiet post per qualifying PvP final. Records compare
                tracked, settled games. Historical results are never reposted.
              </p>
              {toggle("news")}
              {toggle("upsets")}
              {number("threshold", "Minimum underdog spread", 1, 35)}
              {toggle("records")}
              {number("recordMinimum", "Minimum prior finals", 5, 100)}
              <label>
                News channel
                <select
                  value={form.newsChannel}
                  onChange={(e) =>
                    edit({ ...form, newsChannel: e.target.value })
                  }
                >
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="ds-card">
              <small>03 · Roster</small>
              <h3>Coach identity</h3>
              <p>
                Checks run every ten minutes. Only accounts with verified links
                and eligible school roles can be changed.
              </p>
              {toggle("claims")}
              {toggle("roles")}
              {toggle("nicknames")}
              <label>
                Nickname format
                <select
                  value={form.style}
                  onChange={(e) => edit({ ...form, style: e.target.value })}
                >
                  <option value="team-first">Baylor | Coach</option>
                  <option value="coach-first">Coach | Baylor</option>
                </select>
              </label>
              <button onClick={() => nav("Coaches")}>Review coaches →</button>
            </div>
            <div className="ds-card">
              <small>04 · Discord</small>
              <h3>Coach commands</h3>
              <p>
                Replies to the five new commands are visible only to the
                requester. Paused commands stay listed and explain their status.
              </p>
              {(
                ["profile", "h2h", "matchup", "rules", "report"] as Toggle[]
              ).map(toggle)}
            </div>
          </div>
          <details className="ds-card">
            <summary>Game controls & existing automations</summary>
            <p>
              Live score detection and pick locks continue independently. These
              switches control commands and scheduled work. Manual tools remain
              available.
            </p>
            <div className="bp-grid">
              <div>
                {(
                  [
                    "rta",
                    "schedule",
                    "stream",
                    "final",
                    "nominate",
                    "picks",
                    "proposals",
                    "events",
                    "newCoach",
                  ] as Toggle[]
                ).map(toggle)}
              </div>
              <div>
                {(
                  [
                    "titles",
                    "headers",
                    "archive",
                    "media",
                    "film",
                    "gallery",
                    "preview",
                    "recruiting",
                    "invites",
                  ] as Toggle[]
                ).map(toggle)}
              </div>
            </div>
          </details>
          <div className="bp-actions">
            <button
              disabled={busy || !dirty}
              onClick={() => {
                edit(desk.options);
                fail("");
                tell("");
              }}
            >
              Reset edits
            </button>
            <button
              className="ds-save"
              disabled={busy || !dirty}
              onClick={save}
            >
              Save automation
            </button>
          </div>
          <details className="ds-card">
            <summary>Recent briefings and news</summary>
            {desk.deliveries?.length ? (
              desk.deliveries.map((x) => (
                <div className="ds-event" key={x.key}>
                  <b>{x.title}</b>
                  <p>
                    {x.state} · {date(x.at)}
                  </p>
                </div>
              ))
            ) : (
              <p>No deliveries yet.</p>
            )}
          </details>
        </>
      )}
      {(tab === "Game review" || tab === "Coaches") &&
        view &&
        !busy &&
        !error && (
          <div className="bp-grid">
            {tab === "Game review" ? (
              <>
                <div>
                  <div className="ds-card">
                    <small>DM preview · {view.week}</small>
                    <div className="bp-copy">
                      {view.brief.replaceAll("**", "")}
                    </div>
                  </div>
                  <div className="ds-card">
                    <h3>Qualifying headlines</h3>
                    {view.headlines.length ? (
                      view.headlines.map((x) => (
                        <div key={x} className="bp-copy ds-event">
                          {x.replaceAll("**", "")}
                        </div>
                      ))
                    ) : (
                      <p>No qualifying results this week.</p>
                    )}
                  </div>
                </div>
                <div className="ds-card">
                  <h3>Scheduling evidence</h3>
                  <p>
                    Latest 100 thread posts and proposal timestamps. Scheduling
                    phrases are estimates. Check DMs and attendance before
                    ruling. Times are Eastern.
                  </p>
                  {view.reviews.length ? (
                    view.reviews.map((g) => (
                      <div className="ds-event" key={g.thread}>
                        <b>{g.game}</b>
                        <p>{g.details.join(" · ")}</p>
                        <strong>{g.note}</strong>
                        <div>
                          <a
                            href={
                              "https://discord.com/channels/" +
                              server +
                              "/" +
                              g.thread
                            }
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open game thread ↗
                          </a>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p>
                      {form.evidence
                        ? "No unfinished PvP games."
                        : "Scheduling reviews are off."}
                    </p>
                  )}
                  <a href="#pvp-status">Open commissioner rulings →</a>
                </div>
              </>
            ) : (
              <>
                <div className="ds-card" style={{ gridColumn: "1 / -1" }}>
                  <h3>
                    {view.people.filter((p) => p.id).length} of{" "}
                    {view.people.length} coaches linked
                  </h3>
                  <p>
                    Genesis can update{" "}
                    {view.people.filter((p) => p.canNick).length} nicknames.
                    Review the suggested changes below before turning on
                    automatic repairs.
                  </p>
                </div>
                {view.people.map((p) => (
                  <div className="ds-card" key={p.name + p.team}>
                    <small>{p.team}</small>
                    <h3>{p.name}</h3>
                    <p>
                      {p.current || "No nickname"} →{" "}
                      {p.expected || "Manual review"}
                    </p>
                    {p.issue && <p role="alert">{p.issue}</p>}
                    {p.missing && <p>Add team role · {p.missing}</p>}
                    {p.extra.length > 0 && (
                      <p>Remove mapped roles · {p.extra.join(", ")}</p>
                    )}
                    {!p.missing && !p.extra.length && !p.issue && (
                      <p>Team role verified</p>
                    )}
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      {tab === "Support" && cases && (
        <>
          <div className="ds-card">
            <h3>
              Private tickets · {cases.tickets.filter((t) => !t.closed).length}{" "}
              open
            </h3>
            <p>
              Coaches open a case with /report. To read a reply, they use
              /report with their ticket number. Only the reporter and
              commissioner can see the conversation.
            </p>
            <input
              type="search"
              placeholder="Search reports or coach"
              aria-label="Search tickets"
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
            {cases.tickets
              .filter((t) =>
                (t.text + " " + t.author + " " + t.id)
                  .toLowerCase()
                  .includes(filter.toLowerCase())
              )
              .map((t) => (
                <details key={t.id} className="ds-event">
                  <summary>
                    {t.closed ? "Closed" : "Open"} · {t.author} · {date(t.at)}
                  </summary>
                  <p>
                    #{t.id} · Discord {t.from}
                  </p>
                  <div className="bp-copy">{t.text}</div>
                  {t.replies.map((r) => (
                    <div key={r.id} className="bp-copy">
                      <b>
                        {r.by} · {date(r.at)}
                      </b>
                      {"\n"}
                      {r.text}
                    </div>
                  ))}
                  {!t.closed && (
                    <>
                      <textarea
                        maxLength={700}
                        placeholder="Reply privately"
                        aria-label="Private reply"
                        value={replies[t.id] || ""}
                        onChange={(e) =>
                          draft({ ...replies, [t.id]: e.target.value })
                        }
                      />
                      <button
                        disabled={busy || !replies[t.id]?.trim()}
                        onClick={() =>
                          open(tab, {
                            action: "reply",
                            text: replies[t.id],
                            id: t.id,
                          })
                        }
                      >
                        Reply in ticket
                      </button>{" "}
                    </>
                  )}
                  <button
                    disabled={busy}
                    onClick={() =>
                      open(tab, {
                        action: t.closed ? "reopen" : "close",
                        id: t.id,
                      })
                    }
                  >
                    {t.closed ? "Reopen" : "Close ticket"}
                  </button>
                </details>
              ))}
          </div>
        </>
      )}
      {tab === "Discipline" && cases && (
        <div className="bp-grid">
          <div className="ds-card">
            <h3>Private commissioner record</h3>
            <p>
              This records your ruling. It does not suspend a coach, change
              permissions or send a message.
            </p>
            <label>
              Coach
              <select value={who} onChange={(e) => select(e.target.value)}>
                <option value="">All coaches</option>
                {roster.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Entry
              <select value={kind} onChange={(e) => pick(e.target.value)}>
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <textarea
              value={reason}
              maxLength={700}
              aria-label="Private reason"
              placeholder="Reason, evidence or duration"
              onChange={(e) => write(e.target.value)}
            />
            <button
              className="ds-save"
              disabled={busy || !who || !reason.trim()}
              onClick={() =>
                open(tab, { action: "log", who, kind, text: reason })
              }
            >
              Add private entry
            </button>
          </div>
          <div className="ds-card">
            <h3>Disciplinary history</h3>
            {!cases.entries.some((x) => !who || x.who === who) && (
              <p>No entries for this selection.</p>
            )}
            {cases.entries
              .filter((x) => !who || x.who === who)
              .map((x) => (
                <div className="ds-event" key={x.id}>
                  <strong>
                    {x.kind} · {x.name}
                  </strong>
                  <p>{date(x.at)}</p>
                  <div className="bp-copy">{x.text}</div>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
