"use client";

import { useRef, useState, type RefObject } from "react";
import { PlayerLink } from "./PlayerLink";
import type { Section } from "./sections";
import "./directory.css";

function normalize(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function Directory({
  dialog,
  title,
  sections,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  title: string;
  sections: Section[];
}) {
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const terms = normalize(query).trim().split(/\s+/);
  const results = sections
    .map(({ title, links }) => ({
      title,
      links: links.filter(([, label, keywords]) => {
        const haystack = normalize([title, label, keywords].join(" "));
        return terms.every((word) => haystack.includes(word));
      }),
    }))
    .filter((section) => section.links.length);
  function close() {
    dialog.current?.close();
  }
  function reset() {
    setQuery("");
    if (list.current) list.current.style.height = "";
    list.current?.scrollTo(0, 0);
  }
  return (
    <dialog
      ref={dialog}
      className="gn-directory"
      aria-label={title}
      onClose={reset}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="gn-inside">
        <div className="gn-head">
          <strong>{title}</strong>
          <button type="button" onClick={close} aria-label="Close menu">
            ×
          </button>
        </div>
        <label className="gn-search">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 6 6" />
          </svg>
          <input
            type="search"
            placeholder="Find a page or tool"
            aria-label="Find a page or tool"
            value={query}
            onChange={(event) => {
              // Keep the search field still while the result list shrinks.
              if (list.current && !query)
                list.current.style.height = list.current.offsetHeight + "px";
              if (list.current && !event.target.value)
                list.current.style.height = "";
              setQuery(event.target.value);
              list.current?.scrollTo(0, 0);
            }}
          />
        </label>
        <div className="gn-results" ref={list}>
          {results.map(({ title, links }) => (
            <div className="gn-set" role="group" aria-label={title} key={title}>
              <strong>{title}</strong>
              {links.map(([url, label]) => {
                // Some legacy program views read their query only when mounted.
                return url.startsWith("/programs?") ? (
                  <a key={url} href={url} onClick={close}>
                    {label}
                  </a>
                ) : (
                  <PlayerLink key={url} href={url} onClick={close}>
                    {label}
                  </PlayerLink>
                );
              })}
            </div>
          ))}
          {!results.length && (
            <div className="gn-empty" role="status">
              No matches.{" "}
              <button type="button" onClick={reset}>
                Show all
              </button>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
