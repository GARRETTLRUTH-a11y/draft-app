"use client";
import Link from "next/link";
import { useState } from "react";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import type { RulesFeed } from "@/lib/leagueRules";
import { chapters, matches, normalize } from "@/lib/rulebook";
function highlight(s: string, q: string) {
  const words = normalize(q).split(" ").filter(Boolean);
  if (!words.length) return s;
  return s
    .split(new RegExp("(" + words.join("|") + ")", "gi"))
    .map((v, i) => (i % 2 ? <mark key={i}>{v}</mark> : v));
}
function inline(s: string, q: string) {
  return s
    .split(/(https?:\/\/[^\s<>*]+|~~.+?~~|\*\*.+?\*\*|__.+?__)/g)
    .map((v, i) => {
      if (i % 2 === 0) return <span key={i}>{highlight(v, q)}</span>;
      if (/^https?:/.test(v))
        return (
          <a href={v} key={i} target="_blank" rel="noreferrer">
            {highlight(v, q)}
          </a>
        );
      if (v.startsWith("~~"))
        return <del key={i}>{highlight(v.slice(2, -2), q)}</del>;
      return <strong key={i}>{highlight(v.slice(2, -2), q)}</strong>;
    });
}
export function Rules() {
  const { result, error, busy, login, refresh } = useCommissionerFeed<
    RulesFeed & { savedAt?: string; historical?: string }
  >("/api/genesis/rules");
  const [query, type] = useState(""),
    [section, select] = useState("");
  const all = result ? chapters(result) : [];
  const selected = all.some((c) => c.name === section) ? section : "";
  const sections = all
    .filter((c) => !selected || c.name === selected)
    .map((c) => ({ ...c, rules: c.rules.filter((r) => matches(r, query)) }))
    .filter((c) => c.rules.length);
  const count = sections.reduce((n, c) => n + c.rules.length, 0);
  const originals = result?.posts.flatMap((p) => p.files) ?? [];
  const missing = originals.filter((f) => !f.transcript);
  return (
    <>
      <header>
        <div className="gh-kicker">Genesis Dynasty · League handbook</div>
        <h1>Rulebook</h1>
        {result?.url && (
          <a href={result.url} target="_blank" rel="noreferrer">
            Discord #rules ↗
          </a>
        )}
      </header>
      {login ? (
        <Link className="gh-btn" href="/login?redirect=/rules">
          League sign-in →
        </Link>
      ) : error ? (
        <p role="alert">
          {error} <button onClick={refresh}>Retry</button>
        </p>
      ) : !result ? (
        <p>Reading #rules…</p>
      ) : (
        <>
          {result.historical && (
            <div className="rb-archive" role="status">
              <strong>Archive · {result.historical}</strong>
              The current Discord rulebook is unavailable. These older rules are
              for reference only. Check with the commissioner for current
              rulings.
            </div>
          )}
          {result.savedAt && (
            <p role="status" className="rb-note">
              Discord refresh unavailable. Showing the copy saved{" "}
              {new Date(result.savedAt).toLocaleString()}.
            </p>
          )}
          <div className="rule-tools">
            <input
              type="search"
              maxLength={100}
              value={query}
              aria-label="Search all rules"
              placeholder="Search all rules, e.g. streaming or 4th down"
              onChange={(e) => {
                type(e.target.value);
                select("");
              }}
            />
            <button disabled={busy} onClick={refresh}>
              {busy ? "Updating…" : "Refresh ↻"}
            </button>
          </div>
          <div className="rb-layout">
            <aside>
              <div className="gh-kicker">Sections</div>
              <div className="rb-index">
                {["", ...all.map((c) => c.name)].map((name) => (
                  <button
                    key={name}
                    aria-pressed={selected === name}
                    onClick={() => select(name)}
                  >
                    {name || "All rules"}
                    <span>
                      {
                        all
                          .filter((c) => !name || name === c.name)
                          .flatMap((c) => c.rules)
                          .filter((r) => matches(r, query)).length
                      }
                    </span>
                  </button>
                ))}
              </div>
            </aside>
            <div className="rb-content">
              <div className="rule-meta">
                <span aria-live="polite">
                  {count} {count === 1 ? "entry" : "entries"}
                </span>
                {(selected || query) && (
                  <button
                    onClick={() => {
                      select("");
                      type("");
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              {!!originals.length && (
                <details className="rb-originals" open={!!missing.length}>
                  <summary>Original files · {originals.length}</summary>
                  {missing.length > 0 && (
                    <p>
                      Some files have no searchable text yet. Check the
                      originals below.
                    </p>
                  )}
                  {originals.map((f, i) => (
                    <a
                      className="rule-file"
                      key={f.url + i}
                      target="_blank"
                      rel="noreferrer"
                      href={f.url}
                    >
                      {f.name} ↗
                    </a>
                  ))}
                </details>
              )}
              {originals.some((f) => f.transcript) && (
                <p className="rb-note">
                  Text from graphics is machine-read. Check the original for
                  exact wording and numbers.
                </p>
              )}
              {result.more && (
                <a href={result.url}>Earlier posts in Discord ↗</a>
              )}
              {!count && (
                <p>
                  No matching rules. Try a shorter search or clear the filters.
                </p>
              )}
              {sections.map((c) => (
                <section key={c.name}>
                  <h2>{c.name}</h2>
                  {c.rules.map((r) => (
                    <article key={r.number} id={"rule-" + r.number}>
                      <div className="rb-id">{r.number}</div>
                      <div>
                        {r.title && <h3>{highlight(r.title, query)}</h3>}
                        {r.body && (
                          <div className="rule-line">
                            {inline(r.body, query)}
                          </div>
                        )}
                        <footer>
                          {r.post.pinned && <span>Pinned</span>}
                          {r.file && (
                            <a
                              href={r.file.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Original graphic ↗
                            </a>
                          )}
                          {result.historical ? (
                            <span>Archive · {result.historical}</span>
                          ) : (
                            <a
                              href={r.post.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Discord ↗
                            </a>
                          )}
                          {new Date(r.post.updated).toLocaleDateString(
                            "en-US",
                            {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                              ...(result.historical ? { timeZone: "UTC" } : {}),
                            },
                          )}
                        </footer>
                      </div>
                    </article>
                  ))}
                </section>
              ))}
              {result.posts
                .filter((p) => p.embeddedImage)
                .map((p) => (
                  <a key={p.id} className="rule-file" href={p.url}>
                    View embedded graphic on Discord ↗
                  </a>
                ))}
            </div>
          </div>
        </>
      )}
    </>
  );
}
