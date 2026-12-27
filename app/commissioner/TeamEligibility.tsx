"use client";
import { useState } from "react";
import { CFB_TEAMS } from "@/lib/cfbTeams";
import {
  prestigePolicy,
  describeLimits,
  type TeamLimits,
} from "@/lib/teamLimits";
const schools = CFB_TEAMS.map((t) => t.name).sort((a, b) => a.localeCompare(b));
const counts = Array.from({ length: 13 }, (_, i) => i);
export function TeamEligibility({
  limits,
  cap,
  busy,
  update,
  apply,
  count,
}: {
  limits: TeamLimits;
  cap: number;
  busy: boolean;
  update: (limits: TeamLimits, cap: number) => void;
  apply: () => void;
  count?: number;
}) {
  const [open, toggle] = useState(false),
    [search, filter] = useState("");
  const change = (delta: Partial<TeamLimits>) =>
    update({ ...limits, ...delta }, cap);
  const suggestions = schools.filter(
    (n) =>
      !limits.excluded.includes(n) &&
      n.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="ob-eligibility">
      <small>Required For Each Invite</small>
      <div className="ob-row">
        <strong>
          {describeLimits(cap, limits)} · {limits.excluded.length} Excluded
        </strong>
        <button
          type="button"
          disabled={busy}
          aria-expanded={open}
          onClick={() => toggle(!open)}
        >
          {open ? "Close Settings" : "Set Team Eligibility"}
        </button>
      </div>
      {open && (
        <fieldset disabled={busy}>
          <div className="ob-grid">
            <label>
              Minimum PvPs Left
              <select
                value={limits.minPvp}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  change({
                    minPvp: n,
                    maxPvp:
                      limits.maxPvp !== null && limits.maxPvp < n
                        ? null
                        : limits.maxPvp,
                  });
                }}
              >
                {counts.map((n) => (
                  <option key={n} value={n}>
                    {n || "0 · No Minimum"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Maximum PvPs Left
              <select
                value={limits.maxPvp ?? ""}
                onChange={(e) =>
                  change({
                    maxPvp:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              >
                <option value="">No Maximum</option>
                {counts.slice(limits.minPvp).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Maximum Team Prestige
              <select
                value={cap}
                onChange={(e) => update(limits, Number(e.target.value))}
              >
                {Array.from({ length: 10 }, (_, i) => (i + 1) / 2).map((n) => (
                  <option value={n} key={n}>
                    {n.toFixed(1)} ★ And Below{n === 3 ? " (Default)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Maximum Team OVR
              <select
                value={limits.maxOverall ?? ""}
                onChange={(e) =>
                  change({
                    maxOverall: e.target.value ? Number(e.target.value) : null,
                  })
                }
              >
                <option value="">No OVR Cap</option>
                {Array.from({ length: 99 }, (_, i) => 99 - i).map((n) => (
                  <option key={n} value={n}>
                    {n} OVR And Below
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p>
            Unplayed games this week count. Set the minimum and maximum to the
            same number for an exact count.
          </p>
          <label>
            Exclude Schools
            <input
              type="search"
              autoComplete="off"
              value={search}
              onChange={(e) => filter(e.target.value)}
              placeholder="Search all schools, including former teams"
            />
          </label>
          {search.trim() && (
            <div className="ob-options">
              {suggestions.length ? (
                suggestions.map((name) => (
                  <button
                    type="button"
                    key={name}
                    onClick={() => {
                      change({ excluded: [...limits.excluded, name].sort() });
                      filter("");
                    }}
                  >
                    + Exclude {name}
                  </button>
                ))
              ) : (
                <p>No other schools match.</p>
              )}
            </div>
          )}
          {!!limits.excluded.length && (
            <div className="ob-blocked">
              {limits.excluded.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-label={"Remove exclusion for " + name}
                  onClick={() =>
                    change({
                      excluded: limits.excluded.filter((n) => n !== name),
                    })
                  }
                >
                  {name} ×
                </button>
              ))}
            </div>
          )}
          <p>
            {prestigePolicy} Your prestige selection applies to this invitation.
            The next invitation starts at 3.0 stars. Other filters carry over.
            Existing invitations keep their own limits.
          </p>
          <button
            type="button"
            className="ob-go"
            onClick={() => {
              toggle(false);
              apply();
            }}
          >
            Apply &amp; Preview Teams →
          </button>
        </fieldset>
      )}
      {count === undefined ? (
        <p>
          Review and apply eligibility before creating a link or sending an
          invite.
        </p>
      ) : (
        <p role="status" className={count ? "ob-note" : "ob-error"}>
          {count
            ? count +
              " schools qualify. The live schedule will be checked again when the coach joins."
            : "No schools qualify. Edit the limits or remove exclusions."}
        </p>
      )}
    </div>
  );
}
