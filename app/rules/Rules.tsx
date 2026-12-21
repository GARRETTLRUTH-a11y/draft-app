"use client";
import Link from "next/link";
import { useState } from "react";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import type { RulesFeed } from "@/lib/leagueRules";
function inline(text: string) {
  return text
    .split(
      /(https?:\/\/[^\s<>*]+|\*\*.+?\*\*|__.+?__|~~.+?~~|\x60[^\x60]+\x60)/g,
    )
    .map((s, i) => {
      if (i % 2 === 0) return s;
      if (/^https?:/.test(s))
        return (
          <a key={i} href={s} target="_blank" rel="noopener noreferrer">
            {s}
          </a>
        );
      if (s.startsWith("~~")) return <del key={i}>{s.slice(2, -2)}</del>;
      if (s.startsWith("__")) return <u key={i}>{s.slice(2, -2)}</u>;
      if (s.startsWith("*")) return <strong key={i}>{s.slice(2, -2)}</strong>;
      return <code key={i}>{s.slice(1, -1)}</code>;
    });
}
export function Rules() {
  const { result, error, busy, login, refresh } =
    useCommissionerFeed<RulesFeed>("/api/genesis/rules");
  const [query, type] = useState("");
  const search = query.toLowerCase().trim();
  const posts =
    result?.posts.filter((p) =>
      [p.text, ...p.files.map((f) => f.name)]
        .join(" ")
        .toLowerCase()
        .includes(search),
    ) ?? [];
  return (
    <>
      <header>
        <div className="gh-kicker">Genesis Dynasty · Discord #rules</div>
        <h1>League rules</h1>
        {result && (
          <a href={result.url} target="_blank" rel="noreferrer">
            Open #rules in Discord ↗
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
          <div className="rule-tools">
            <input
              type="search"
              value={query}
              aria-label="Search rules"
              placeholder="Search rules and filenames"
              onChange={(e) => type(e.target.value)}
            />
            <button onClick={refresh} disabled={busy}>
              {busy ? "Updating…" : "Refresh ↻"}
            </button>
          </div>
          {result.more && (
            <p>
              Showing the latest 500 messages.{" "}
              <a href={result.url}>See earlier posts in Discord</a>
            </p>
          )}
          {posts.length === 0 && (
            <p>
              No matching posts.{" "}
              <button onClick={() => type("")}>Clear search</button>
            </p>
          )}
          {posts.map((p) => (
            <article key={p.id} id={"rule-" + p.id}>
              <div className="rule-meta">
                <span>
                  {p.pinned ? "Pinned · " : ""}
                  {new Date(p.updated).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </span>
                <a href={p.url} rel="noreferrer" target="_blank">
                  {p.embeddedImage
                    ? "View graphic on Discord"
                    : "Original post"}{" "}
                  ↗
                </a>
              </div>
              {p.text.split("\n").map((line, i) =>
                /^#{1,3} /.test(line) ? (
                  <h2 key={i}>{inline(line.replace(/^#+ /, ""))}</h2>
                ) : (
                  <div key={i} className="rule-line">
                    {inline(line.replace(/^[-*] /, "• "))}
                  </div>
                ),
              )}
              {p.files.map((f) => (
                <a
                  className="rule-file"
                  href={f.url}
                  key={f.url}
                  rel="noreferrer"
                  target="_blank"
                >
                  {f.image && (
                    // eslint-disable-next-line @next/next/no-img-element -- Signed Discord attachments expire and must bypass shared optimization.
                    <img
                      src={f.url}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      alt={f.name}
                    />
                  )}
                  {f.name} ↗
                </a>
              ))}
            </article>
          ))}
        </>
      )}
    </>
  );
}
