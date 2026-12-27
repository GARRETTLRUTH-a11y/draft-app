"use client";
import { advancePolicy } from "@/lib/advancePolicy";
import { useState } from "react";
import { localInput, timeValue } from "@/lib/rtaActions";
import {
  easternFields,
  easternRange,
  type AdvancePlan,
} from "@/lib/advancePlan";
import { formatAdvanceWindow, type AdvanceWindow } from "@/lib/season";

function iso(value: string) {
  try {
    return timeValue(value);
  } catch {
    return undefined;
  }
}
export function AdvancePlanFields({
  input,
  edit,
  error,
  window,
  dirty,
  update,
  changing = false,
}: {
  input: AdvancePlan;
  edit: (plan: AdvancePlan) => void;
  error: string;
  window: AdvanceWindow | null;
  dirty: boolean;
  update: () => void;
  changing?: boolean;
}) {
  const [mode, choose] = useState(
    input.deadline ? "message" : input.endAt !== undefined ? "range" : "time",
  );
  const [range, setRange] = useState(() => {
    const start = easternFields(input.startAt);
    const end = easternFields(input.endAt);
    return {
      day: start?.day || "",
      from: end && start ? start.time : "19:00",
      to: end?.time || "22:00",
      endDay: end && end.day !== start?.day ? end.day : "",
    };
  });
  function changeRange(patch: Partial<typeof range>) {
    const next = { ...range, ...patch };
    setRange(next);
    edit(easternRange(next.day, next.from, next.to, next.endDay || next.day));
  }
  return (
    <div id="advance-plan" className="wp-check wp-plan">
      {!changing && (
        <>
          <div className="wp-tag">Required · #advance-time</div>
          <h3>When is the next advance?</h3>
        </>
      )}
      <p>{advancePolicy}</p>
      <div className="wp-options" role="group" aria-label="Advance format">
        {Object.entries({
          time: "Date & time",
          range: "Time window",
          message: "Custom message",
        }).map(([value, label]) => (
          <button
            type="button"
            key={value}
            aria-pressed={mode === value}
            onClick={() => {
              if (value === mode) return;
              choose(value);
              if (value === "range") {
                const day = easternFields(input.startAt)?.day;
                changeRange(day && day !== range.day ? { day, endDay: "" } : {});
                return;
              }
              edit({
                startAt: value === "message" ? undefined : input.startAt,
                endAt: undefined,
                deadline: "",
              });
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "message" ? (
        <label>
          Message for the league
          <input
            type="text"
            required
            maxLength={100}
            value={input.deadline ?? ""}
            placeholder="After the last PvP finishes tonight"
            onChange={(e) => edit({ deadline: e.target.value })}
          />
        </label>
      ) : mode === "range" ? (
        <>
          <p>Eastern time · Defaults to 7–10 PM. Adjust either time below.</p>
          <div className="wp-plan-times">
            <label>
              Advance date
              <input
                type="date"
                required
                value={range.day}
                onChange={(e) =>
                  changeRange({ day: e.target.value, endDay: "" })
                }
              />
            </label>
            <label>
              Start (ET)
              <input
                type="time"
                required
                value={range.from}
                onChange={(e) => changeRange({ from: e.target.value })}
              />
            </label>
            <label>
              End (ET)
              <input
                type="time"
                required
                value={range.to}
                onChange={(e) => changeRange({ to: e.target.value })}
              />
            </label>
          </div>
          <details open={!!range.endDay || undefined}>
            <summary>Ends on another day</summary>
            <label>
              End date
              <input
                type="date"
                min={range.day}
                value={range.endDay || range.day}
                onChange={(e) => changeRange({ endDay: e.target.value })}
              />
            </label>
          </details>
        </>
      ) : (
        <>
          <div className="wp-plan-times">
            <label>
              Advance date and time
              <input
                type="datetime-local"
                required
                defaultValue={
                  input.startAt ? localInput(Date.parse(input.startAt)) : ""
                }
                onChange={(e) => edit({ startAt: iso(e.target.value) })}
              />
            </label>
          </div>
          <p>Enter your local time. The league sees Eastern time.</p>
        </>
      )}
      <div aria-live="polite">
        {error ? (
          <p className="wp-required">{error}</p>
        ) : (
          <p>
            Planned advance · <strong>{formatAdvanceWindow(window)}</strong>
          </p>
        )}
      </div>
      {dirty && (
        <button
          className="wp-main"
          type="button"
          disabled={!!error}
          onClick={update}
        >
          Update review
        </button>
      )}
    </div>
  );
}
