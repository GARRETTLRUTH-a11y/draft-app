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
    [choice, select] = useState<School>();
  const shown = schools.filter(
    (s) =>
      s.name.toLowerCase().includes(filter.toLowerCase().trim()) &&
      (!conference || s.conference === conference),
  );
  return (
    <>
      <div className="ob-row">
        <b>
          {shown.length} of {schools.length} Schools
        </b>
        <small>Synced {date(synced)}</small>
      </div>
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
            <TeamLogo name={s.name} size={34} />
            <span>
              <strong>{s.name}</strong>
              <small>
                {s.conference} · {s.overall} OVR
              </small>
            </span>
            <em>{s.stars} ★</em>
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
                  {choice.offense} OFF · {choice.defense} DEF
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
