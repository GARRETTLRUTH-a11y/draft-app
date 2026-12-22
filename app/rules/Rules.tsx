"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { supabase } from "@/lib/supabaseClient";
import {
  type BookView,
  type Article,
  cleanArticles,
  limits,
  maxRules,
} from "@/lib/handbook";
import { normalize } from "@/lib/rulebook";

function highlight(s: string, q: string) {
  const words = normalize(q).split(" ").filter(Boolean);
  if (!words.length) return s;
  const parts = words.map((w) => (w === "4th" ? "4th|fourth" : w));
  return s
    .split(new RegExp("(" + parts.join("|") + ")", "gi"))
    .map((t, i) => (i % 2 ? <mark key={i}>{t}</mark> : t));
}
function date(s: string) {
  return new Date(s).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  });
}
function Reader({
  articles,
  edit,
}: {
  articles: Article[];
  edit?: (i: number) => void;
}) {
  const [query, type] = useState(""),
    [section, select] = useState("");
  const sections = [...new Set(articles.map((r) => r.section))];
  const active = sections.includes(section) ? section : "";
  const words = normalize(query).split(" ");
  const found = articles
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => {
      const text = normalize([r.label, r.title, r.body, r.section].join(" "));
      return words.every((w) => text.includes(w));
    });
  const filtered = found.filter(({ r }) => !active || r.section === active);
  return (
    <>
      <div className="rule-tools">
        <input
          type="search"
          maxLength={100}
          aria-label="Search all rules"
          placeholder="Search rules, e.g. streaming or veto"
          value={query}
          onChange={(e) => {
            type(e.target.value);
            select("");
          }}
        />
        {(active || query) && (
          <button
            onClick={() => {
              select("");
              type("");
            }}
          >
            Clear
          </button>
        )}
      </div>
      <div className="rb-layout">
        <aside>
          <div className="gh-kicker">Sections</div>
          <div className="rb-index">
            {["", ...sections].map((name) => (
              <button
                key={name}
                aria-pressed={name === active}
                onClick={() => select(name)}
              >
                {name || "All rules"}
                <span>
                  {found.filter(({ r }) => !name || r.section === name).length}
                </span>
              </button>
            ))}
          </div>
        </aside>
        <div className="rb-content">
          <div className="rule-meta" aria-live="polite">
            {filtered.length} of {articles.length} entries
          </div>
          {!filtered.length && (
            <p>No matching rules. Try another search or clear the filters.</p>
          )}
          {filtered.map(({ r, i }) => (
            <article key={i} id={"rule-" + (i + 1)}>
              <div className="rb-article-head">
                <span className="rb-id">{highlight(r.label, query)}</span>
                <span className="rb-topic">{highlight(r.section, query)}</span>
                {edit && (
                  <button
                    aria-label={"Edit " + r.title}
                    onClick={() => edit(i)}
                  >
                    Edit
                  </button>
                )}
              </div>
              <h3>{highlight(r.title, query)}</h3>
              <div className="rule-line">{highlight(r.body, query)}</div>
            </article>
          ))}
        </div>
      </div>
    </>
  );
}

async function manage(
  version: number,
  articles?: Article[],
): Promise<BookView> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in as commissioner.");
  const r = await fetch(
    "/api/genesis/rules" + (articles ? "" : "?revision=" + version),
    {
      method: articles ? "PUT" : "GET",
      headers: {
        Authorization: "Bearer " + session.access_token,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      body: articles
        ? JSON.stringify({ revision: version, articles })
        : undefined,
      signal: AbortSignal.timeout(18000),
    },
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Could not open this revision.");
  return data;
}

type Draft = {
  revision: number;
  articles: Article[];
  index: number;
  from?: number;
  preview: boolean;
};
function Manager({
  book,
  replace,
}: {
  book: BookView;
  replace: (next: BookView) => void;
}) {
  const [draft, set] = useState<Draft>();
  const [busy, wait] = useState(false),
    [message, tell] = useState(""),
    [error, warn] = useState("");
  const [version, pick] = useState("");
  const rows = draft?.articles ?? book.articles;
  const current = draft && draft.articles[draft.index];
  const valid = !!cleanArticles(rows);
  const stale = draft && draft.revision !== book.revision;
  const dirty = draft && JSON.stringify(rows) !== JSON.stringify(book.articles);
  const previous = Number(version) || book.revision - 1;
  useEffect(() => {
    if (!dirty) return;
    function stop(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [dirty]);
  function top() {
    document.getElementById("rb-manager")?.scrollIntoView({ block: "start" });
  }
  function begin(index: number) {
    set({ articles: rows, index, revision: book.revision, preview: false });
    warn("");
    tell("");
    top();
  }
  function add() {
    const row: Article = {
      label: "",
      title: "",
      body: "",
      section: current?.section || rows.at(-1)?.section || "General",
    };
    set({
      articles: [...rows, row],
      index: rows.length,
      revision: draft?.revision ?? book.revision,
      preview: false,
      from: draft?.from,
    });
    warn("");
    tell("");
    top();
  }
  function change(k: keyof Article, value: string) {
    if (!draft) return;
    set({
      ...draft,
      articles: rows.map((r, i) =>
        i === draft.index ? { ...r, [k]: value } : r,
      ),
    });
  }
  function move(delta: number) {
    if (!draft || !current) return;
    const index = draft.index + delta;
    const articles = [...rows];
    articles.splice(draft.index, 1);
    articles.splice(index, 0, current);
    set({ ...draft, articles, index });
  }
  function remove() {
    if (
      !draft ||
      !current ||
      !window.confirm(
        "Remove " + (current.title || "this entry") + " from your draft?",
      )
    )
      return;
    set({
      ...draft,
      articles: rows.filter((_, i) => i !== draft.index),
      index: Math.min(rows.length - 2, draft.index),
    });
  }
  async function history() {
    wait(true);
    warn("");
    tell("");
    try {
      const old = await manage(previous);
      set({
        articles: old.articles,
        revision: book.revision,
        from: old.revision,
        index: 0,
        preview: true,
      });
      top();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not load revision.");
    } finally {
      wait(false);
    }
  }
  async function publish() {
    if (
      !draft ||
      busy ||
      !dirty ||
      !valid ||
      stale ||
      !window.confirm(
        "Publish this rulebook to all members? The current revision will remain in history.",
      )
    )
      return;
    wait(true);
    warn("");
    try {
      const saved = await manage(draft.revision, rows);
      replace(saved);
      set(undefined);
      pick("");
      tell(
        "Revision " +
          saved.revision +
          " published to members. Previous versions are in History.",
      );
      top();
    } catch (e) {
      warn(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Check the member page to verify publication before retrying.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div id="rb-manager">
      <div className="rb-admin">
        <div className="rb-actions">
          <strong>
            {draft
              ? draft.from
                ? "Based on revision " + draft.from
                : "Unpublished draft"
              : "Manage rulebook"}
          </strong>
          {!draft && <Link href="/rules">Member view ↗</Link>}
        </div>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {stale && (
          <p role="alert">
            Another revision was published. Copy any edits before discarding
            this draft.
          </p>
        )}
        {!draft ? (
          <div className="rb-actions">
            <button
              className="rb-primary"
              disabled={busy || rows.length >= maxRules}
              onClick={add}
            >
              + Add rule
            </button>
            <button disabled={busy} onClick={() => begin(0)}>
              Edit rulebook
            </button>
            {book.revision > 1 && (
              <details>
                <summary>History</summary>
                <div className="rb-actions">
                  <select
                    aria-label="Previous revision"
                    value={previous}
                    onChange={(e) => pick(e.target.value)}
                  >
                    {Array.from(
                      { length: book.revision - 1 },
                      (_, i) => book.revision - 1 - i,
                    ).map((n) => (
                      <option key={n} value={n}>
                        Revision {n}
                        {n === 1 ? " · PDF import" : ""}
                      </option>
                    ))}
                  </select>
                  <button onClick={history} disabled={busy}>
                    Preview revision
                  </button>
                </div>
              </details>
            )}
          </div>
        ) : (
          <>
            {!draft.preview && current && (
              <fieldset disabled={busy}>
                <label>
                  Choose entry
                  <select
                    value={draft.index}
                    onChange={(e) =>
                      set({ ...draft, index: Number(e.target.value) })
                    }
                  >
                    {rows.map((r, i) => (
                      <option key={i} value={i}>
                        {i + 1}. {r.title || "Untitled entry"}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="rb-fields">
                  <label>
                    Article label
                    <input
                      value={current.label}
                      maxLength={limits.label}
                      onChange={(e) => change("label", e.target.value)}
                      placeholder="Article XIII"
                    />
                  </label>
                  <label>
                    Section
                    <input
                      list="rb-sections"
                      value={current.section}
                      maxLength={limits.section}
                      onChange={(e) => change("section", e.target.value)}
                    />
                  </label>
                  <datalist id="rb-sections">
                    {Array.from(new Set(rows.map((r) => r.section))).map(
                      (s) => (
                        <option key={s} value={s} />
                      ),
                    )}
                  </datalist>
                </div>
                <label>
                  Title
                  <input
                    value={current.title}
                    maxLength={limits.title}
                    onChange={(e) => change("title", e.target.value)}
                  />
                </label>
                <label>
                  Rule text
                  <textarea
                    value={current.body}
                    rows={8}
                    maxLength={limits.body}
                    onChange={(e) => change("body", e.target.value)}
                  />
                </label>
                <div className="rb-actions">
                  <button disabled={!draft.index} onClick={() => move(-1)}>
                    Move up
                  </button>
                  <button
                    disabled={draft.index === rows.length - 1}
                    onClick={() => move(1)}
                  >
                    Move down
                  </button>
                  <button
                    disabled={rows.length >= maxRules || !valid}
                    onClick={add}
                  >
                    + Add rule
                  </button>
                  <button
                    className="rb-danger"
                    disabled={rows.length === 1}
                    onClick={remove}
                  >
                    Remove rule
                  </button>
                </div>
                <p>
                  Reordering keeps article labels and cross-references as
                  written. Edit them above if needed.
                </p>
              </fieldset>
            )}
            {!valid && (
              <p role="alert">
                Complete the label, section, title and rule text for every
                entry. The book must fit within 180 KB.
              </p>
            )}
            <div className="rb-actions">
              {draft.preview && (
                <button
                  className="rb-primary"
                  onClick={publish}
                  disabled={busy || !valid || !dirty || !!stale}
                >
                  {busy
                    ? "Saving…"
                    : draft.from
                      ? "Publish as new revision"
                      : "Publish changes"}
                </button>
              )}
              <button
                disabled={busy || (!valid && !draft.preview)}
                className={!draft.preview ? "rb-primary" : ""}
                onClick={() => {
                  set({ ...draft, preview: !draft.preview });
                  top();
                }}
              >
                {draft.preview ? "Back to editing" : "Preview changes"}
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  if (!dirty || window.confirm("Discard this draft?")) {
                    set(undefined);
                    warn("");
                  }
                }}
              >
                {dirty ? "Discard draft" : "Close"}
              </button>
            </div>
            <p>
              {dirty
                ? "Changes stay in this tab until published."
                : "No changes from the published book."}
            </p>
          </>
        )}
      </div>
      {(!draft || draft.preview) && (
        <Reader
          articles={rows}
          edit={
            busy
              ? undefined
              : (i) => {
                  if (draft) {
                    set({ ...draft, index: i, preview: false });
                    top();
                  } else begin(i);
                }
          }
        />
      )}
    </div>
  );
}
export function Rules({ admin = false }: { admin?: boolean }) {
  const { result, error, busy, login, refresh, replace } =
    useCommissionerFeed<BookView>("/api/genesis/rules", !admin);
  return (
    <>
      <header className="rb-hero">
        <div className="gh-kicker">
          Genesis Dynasty{" "}
          <span className="rb-platforms" aria-label="PlayStation and Xbox" />
        </div>
        <h1>League Rulebook</h1>
        {result && (
          <div className="rb-meta">
            <span>
              Revision {result.revision} · {date(result.published)}
            </span>
            {result.owner && !admin && (
              <Link href="/commissioner#rules">Edit as commissioner →</Link>
            )}
          </div>
        )}
      </header>
      {login ? (
        <Link
          className="gh-btn"
          href={
            admin
              ? "/login?redirect=/commissioner%23rules"
              : "/login?redirect=/rules"
          }
        >
          League sign-in →
        </Link>
      ) : error ? (
        <p role="alert">
          {error} <button onClick={refresh}>Retry</button>
        </p>
      ) : !result ? (
        <p>Loading rulebook…</p>
      ) : (
        <>
          {result.offline && (
            <div className="rb-archive" role="status">
              Showing a saved copy. Recent edits may be missing.{" "}
              <button disabled={busy} onClick={refresh}>
                Retry
              </button>
            </div>
          )}
          {admin && result.owner && !result.offline ? (
            <Manager book={result} replace={replace} />
          ) : (
            <Reader articles={result.articles} />
          )}
        </>
      )}
    </>
  );
}
