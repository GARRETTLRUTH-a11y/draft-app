"use client";
import { useState } from "react";
import { localInput, timeValue } from "@/lib/rtaActions";
import { type AdvancePlan } from "@/lib/advancePlan";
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
}: {
  input: AdvancePlan;
  edit: (plan: AdvancePlan) => void;
  error: string;
  window: AdvanceWindow | null;
  dirty: boolean;
  update: () => void;
}) {
  const [mode, choose] = useState(
    input.deadline ? "message" : input.endAt ? "range" : "time",
  );
  return (
    <div id="advance-plan" className="wp-check wp-plan">
      <div className="wp-tag">Required · #advance-time</div>
      <h3>When is the next advance?</h3>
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
              edit({
                startAt: value === "message" ? undefined : input.startAt,
                endAt: value === "range" ? "" : undefined,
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
      ) : (
        <>
          <div className="wp-plan-times">
            <label>
              {mode === "range" ? "Start" : "Advance date and time"}
              <input
                type="datetime-local"
                required
                defaultValue={
                  input.startAt ? localInput(Date.parse(input.startAt)) : ""
                }
                onChange={(e) => edit({ startAt: iso(e.target.value) })}
              />
            </label>
            {mode === "range" && (
              <label>
                End
                <input
                  type="datetime-local"
                  required
                  defaultValue={
                    input.endAt ? localInput(Date.parse(input.endAt)) : ""
                  }
                  onChange={(e) => edit({ endAt: iso(e.target.value) ?? "" })}
                />
              </label>
            )}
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
