"use client";
import Image from "next/image";
import { useState, useEffect } from "react";
import Link from "next/link";
import { useCommissionerFeed } from "@/components/hub/useCommissionerFeed";
import { TeamLogo } from "@/components/School";
import type { Directory } from "@/lib/coachDirectory";
import { zones } from "@/lib/contactFields";
function Copy({ label, value }: { label: string; value: string | null }) {
  const [status, set] = useState("");
  if (!value) return <span>Unconfirmed</span>;
  return (
    <button
      title={"Copy " + label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
        } catch {
          set("Select to copy");
        }
        setTimeout(() => set(""), 1800);
      }}
    >
      <span>{value}</span>
      <small aria-live="polite">{status || "Copy"}</small>
    </button>
  );
}
export function Contacts() {
  const { result, error, login, busy, refresh } =
    useCommissionerFeed<Directory>("/api/genesis/contacts");
  const [q, search] = useState(""),
    [filter, choose] = useState("");
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  if (!result)
    return (
      <section>
        <h1>Coach contacts</h1>
        {login ? (
          <Link className="gh-btn" href="/login?redirect=/contacts">
            League sign-in →
          </Link>
        ) : busy ? (
          "Loading roster…"
        ) : (
          <p>
            {error} <button onClick={refresh}>Retry</button>
          </p>
        )}
      </section>
    );
  const rows = result.rows.filter(
    (r) =>
      (!filter || r.platform === filter) &&
      [r.name, r.team, r.discord, r.tag, r.dynastyName, r.zone, r.conference]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <header>
        <div className="gh-kicker">Genesis Dynasty · {result.year}</div>
        <h1>Coach contacts</h1>
        <p>Find your opponent and copy their Discord handle or gamertag.</p>
      </header>
      <div className="gc-tools">
        <input
          aria-label="Search contacts"
          type="search"
          value={q}
          onChange={(e) => search(e.target.value)}
          placeholder="Search team, coach, handle or time zone"
        />
        <select
          aria-label="Console"
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All consoles</option>
          <option value="PS">PlayStation</option>
          <option>Xbox</option>
        </select>
      </div>
      <p>
        {rows.length} of {result.rows.length} coaches · Times shown in each
        coach’s local zone
      </p>
      <div className="gc-head">
        <span>Team &amp; coach</span>
        <span>Discord</span>
        <span>Console &amp; gamertag</span>
        <span>Local time</span>
      </div>
      {rows.map((r) => (
        <article key={r.team}>
          <div className="gc-team">
            <TeamLogo name={r.team} size={38} />
            <div>
              <b>
                {r.team}
                {r.cpu ? " · CPU*" : ""}
              </b>
              <span>
                {r.name} · {r.conference}
              </span>
            </div>
          </div>
          <div>
            <small className="gc-mobile">Discord</small>
            <Copy label="Discord" value={r.discord} />
          </div>
          <div>
            <small className={r.platform === "Xbox" ? "gc-xbox" : "gc-ps"}>
              {r.platform && (
                <Image
                  unoptimized
                  src={r.platform === "Xbox" ? "/xbox.svg" : "/playstation.svg"}
                  width={22}
                  height={20}
                  alt=""
                />
              )}
              {r.platform === "PS"
                ? "PlayStation"
                : r.platform ||
                  (r.dynastyName ? "Dynasty username" : "Console")}
            </small>
            <Copy
              label={r.tag ? "gamertag" : "Dynasty username"}
              value={r.tag ?? r.dynastyName}
            />
            {!r.platform && !r.tag && r.dynastyName && (
              <small>Console unconfirmed</small>
            )}
            {r.tag && r.dynastyName && r.tag !== r.dynastyName && (
              <>
                <small>Dynasty username</small>
                <Copy label="Dynasty username" value={r.dynastyName} />
              </>
            )}
          </div>
          <div className="gc-time">
            {r.zone ? (
              <>
                <b>
                  {new Date(now).toLocaleTimeString("en-US", {
                    timeZone: zones[r.zone],
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </b>
                <span>{r.zone}</span>
              </>
            ) : (
              "Time zone unconfirmed"
            )}
          </div>
        </article>
      ))}
      {!rows.length && (
        <button
          onClick={() => {
            search("");
            choose("");
          }}
        >
          Clear filters
        </button>
      )}
    </>
  );
}
