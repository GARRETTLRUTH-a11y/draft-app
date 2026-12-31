"use client";
import { browserSession } from "@/lib/supabaseClient";
import { useState } from "react";
import type { School } from "@/lib/onboardingTeams";
import { TeamLogo } from "@/components/School";

export async function call<T>(body: object, uid?: string): Promise<T> {
  const session = await browserSession();
  if (!session || (uid && uid !== session.user.id))
    throw new Error("Sign in again to continue.");
  const response = await fetch("/api/genesis/onboarding", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    cache: "no-store",
    redirect: "error",
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "Please refresh and try again.");
  return data;
}
export const date = (value: number | string) =>
  new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export function Schools({
  schools,
  synced,
  onJoin,
  busy,
}: {
  schools: School[];
  synced: string;
  onJoin?: (school: School) => void;
  busy: boolean;
}) {
  const [filter, search] = useState(""),
    [conference, limit] = useState(""),
    [order, sort] = useState("pvp"),
    [picked, select] = useState<School>();
  const shown = schools
    .filter(
      (s) =>
        s.name.toLowerCase().includes(filter.toLowerCase().trim()) &&
        (!conference || s.conference === conference),
    )
    .sort((a, b) => {
      const counts = b.pvps.length - a.pvps.length;
      return (
        (order === "pvp"
          ? counts
          : order === "few"
            ? -counts
            : order === "ovr"
              ? b.overall - a.overall
              : order === "name"
                ? a.name.localeCompare(b.name)
                : b.stars - a.stars) ||
        b.overall - a.overall ||
        counts ||
        a.name.localeCompare(b.name)
      );
    });
  const choice = picked && shown.includes(picked) ? picked : undefined;
  return (
    <>
      <div className="ob-row">
        <b>
          {shown.length} of {schools.length} Schools
        </b>
        <small>Synced {date(synced)}</small>
      </div>
      <label className="ob-sort">
        Sort Teams By
        <select value={order} onChange={(e) => sort(e.target.value)}>
          <option value="pvp">Most Remaining PvPs</option>
          <option value="few">Fewest Remaining PvPs</option>
          <option value="ovr">Highest OVR</option>
          <option value="stars">Highest Prestige</option>
          <option value="name">School Name</option>
        </select>
      </label>
      <div className="ob-grid">
        <input
          type="search"
          aria-label="Search schools"
          placeholder="Find a school"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Conference"
          value={conference}
          onChange={(e) => limit(e.target.value)}
        >
          <option value="">All Conferences</option>
          {Array.from(new Set(schools.map((s) => s.conference)))
            .sort()
            .map((c) => (
              <option key={c}>{c}</option>
            ))}
        </select>
      </div>
      {!shown.length && (
        <p>
          {schools.length
            ? "Try another school or conference."
            : "No programs qualify right now. Ask the commissioner to review availability."}
        </p>
      )}
      <div className="ob-teams">
        {shown.map((s) => (
          <button
            key={s.name}
            type="button"
            className="ob-team"
            disabled={!onJoin || busy}
            aria-pressed={choice === s}
            onClick={() => select(s)}
          >
            <span className="ob-school-head">
              <TeamLogo name={s.name} size={34} />
              <span>
                <strong>{s.name}</strong>
                <small>
                  {s.conference} · {s.overall} OVR
                </small>
              </span>
              <em>{s.stars} ★</em>
            </span>
            <span className="ob-fixtures">
              <b>
                {s.pvps.length} {s.pvps.length === 1 ? "PvP" : "PvPs"} Left
              </b>
              {s.pvps.map((g) => (
                <span className="ob-fixture" key={g.week + g.opponent}>
                  <span>Wk {g.week}</span>
                  <span data-verbatim>
                    {g.home ? "vs" : "@"} {g.opponent}
                  </span>
                  {g.current && <i>This Week</i>}
                </span>
              ))}
            </span>
          </button>
        ))}
      </div>
      {onJoin && (
        <div className="ob-dock">
          {choice ? (
            <>
              <div className="ob-row">
                <span>
                  <b>{choice.name}</b> · {choice.stars} ★
                </span>
                <small>
                  {choice.pvps.length}{" "}
                  {choice.pvps.length === 1 ? "PvP" : "PvPs"} · {choice.offense}{" "}
                  OFF · {choice.defense} DEF
                </small>
              </div>
              <p>
                This locks in your school. Only the commissioner can change it
                later.
              </p>
              <button
                className="ob-go"
                disabled={busy}
                onClick={() => onJoin(choice)}
              >
                Confirm {choice.name} &amp; Join League →
              </button>
            </>
          ) : (
            <p>Choose a school to confirm your spot.</p>
          )}
        </div>
      )}
    </>
  );
}
