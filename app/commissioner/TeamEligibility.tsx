"use client";
import { useState } from "react";
import { CFB_TEAMS, CONFERENCE_ORDER } from "@/lib/cfbTeams";
import {
  powerFour,
  powerFourOnly,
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
  saved,
}: {
  limits: TeamLimits;
  cap: number;
  busy: boolean;
  update: (limits: TeamLimits, cap: number) => void;
  apply: () => void;
  count?: number;
  saved: boolean;
}) {
  const [open, toggle] = useState(false),
    [search, filter] = useState("");
  const change = (delta: Partial<TeamLimits>) =>
    update({ ...limits, ...delta }, cap);
  const selected = limits.conferences ?? [];
  const include = limits.conferenceMode === "include";
  const powerOnly =
    include &&
    selected.length === powerFour.length &&
    powerFour.every((name) => selected.includes(name));
  const stars = Array.from({ length: 10 }, (_, i) => (i + 1) / 2);
  const ratings = Array.from({ length: 99 }, (_, i) => i + 1);
  const suggestions = schools.filter(
    (n) =>
      !limits.excluded.includes(n) &&
      n.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="ob-eligibility">
      <small>
        {saved ? "Saved for future invites" : "Unsaved eligibility"}
      </small>
      <div className="ob-row">
        <strong>
          {describeLimits(cap, limits)} · {limits.excluded.length} Schools
          Excluded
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
              Minimum Team Prestige
              <select
                value={limits.minPrestige ?? 0}
                onChange={(e) =>
                  change({ minPrestige: Number(e.target.value) })
                }
              >
                <option value={0}>No Minimum</option>
                {stars.map((n) => (
                  <option key={n} value={n} disabled={n > cap}>
                    {n.toFixed(1)} ★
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
                {stars
                  .filter((n) => n >= (limits.minPrestige ?? 0))
                  .map((n) => (
                    <option value={n} key={n}>
                      {n.toFixed(1)} ★{n === 3 ? " (Default)" : ""}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Minimum Team OVR
              <select
                value={limits.minOverall ?? ""}
                onChange={(e) =>
                  change({
                    minOverall: e.target.value ? Number(e.target.value) : null,
                  })
                }
              >
                <option value="">No Minimum</option>
                {ratings
                  .filter((n) => n <= (limits.maxOverall ?? 99))
                  .map((n) => (
                    <option key={n} value={n}>
                      {n} OVR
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
                {ratings
                  .filter((n) => n >= (limits.minOverall ?? 1))
                  .reverse()
                  .map((n) => (
                    <option key={n} value={n}>
                      {n} OVR
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <p>
            Both ends of each range count. Choose matching values for an exact
            rating or PvP count. Unplayed games this week count.
          </p>
          <div className="ob-row">
            <button
              type="button"
              aria-pressed={powerOnly}
              style={
                powerOnly
                  ? {
                      background: "#123b2d",
                      borderColor: "#53cf99",
                      color: "#fff",
                    }
                  : undefined
              }
              onClick={() => update(powerFourOnly(limits), cap)}
            >
              {powerOnly ? "✓ " : ""}Power 4 Only
            </button>
            <span>{powerFour.join(" · ")}</span>
          </div>
          <label>
            Conference Filter
            <select
              value={limits.conferenceMode ?? "exclude"}
              onChange={(e) =>
                change({
                  conferenceMode:
                    e.target.value === "include" ? "include" : "exclude",
                })
              }
            >
              <option value="exclude">Exclude selected conferences</option>
              <option value="include">Include only selected conferences</option>
            </select>
          </label>
          <div
            role="group"
            aria-label="Conferences"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))",
              gap: 8,
              marginBlock: 12,
            }}
          >
            {CONFERENCE_ORDER.map((name) => {
              const active = selected.includes(name);
              return (
                <button
                  type="button"
                  key={name}
                  aria-pressed={active}
                  style={
                    active
                      ? {
                          background: include ? "#123b2d" : "#482228",
                          borderColor: include ? "#53cf99" : "#ed8589",
                          color: "#fff",
                        }
                      : undefined
                  }
                  onClick={() =>
                    change({
                      conferences: active
                        ? selected.filter((c) => c !== name)
                        : [...selected, name],
                    })
                  }
                >
                  {active ? (include ? "✓ " : "− ") : ""}
                  {name}
                </button>
              );
            })}
          </div>
          <div className="ob-row">
            <span role="status">
              {selected.length
                ? (include ? "Included only · " : "Excluded · ") +
                  selected.join(", ")
                : include
                  ? "Select at least one conference."
                  : "All conferences included"}
            </span>
            <button
              type="button"
              onClick={() =>
                change({ conferenceMode: "exclude", conferences: [] })
              }
            >
              Reset to All
            </button>
          </div>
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
            Saved filters apply to future invites until you change them.
            Existing invites keep their original settings.
          </p>
          <button
            type="button"
            className="ob-go"
            disabled={include && !selected.length}
            onClick={() => {
              toggle(false);
              apply();
            }}
          >
            {saved ? "Preview Teams" : "Save & Preview Teams"} →
          </button>
        </fieldset>
      )}
      {count === undefined ? (
        <p>
          {saved
            ? "Ready to invite. Team availability is checked when you send an invite and when a coach joins."
            : "Save eligibility before creating a link or sending an invite."}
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
