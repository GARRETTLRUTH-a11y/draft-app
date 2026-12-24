"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
type Failure = { id: string; message: string };
type Review = {
  total: number;
  schools: number;
  verified: number;
  remaining: number;
  branded: number;
  extras: number;
  active: number;
  assigned: number;
  tech: string[];
  issues: string[];
  blocked: string[];
  other: string[];
  failed?: Failure[];
  wait?: number;
};
export function TeamStyle() {
  const [data, set] = useState<Review>(),
    [busy, work] = useState(false),
    [all, scope] = useState(false),
    [status, tell] = useState(""),
    [errors, warn] = useState<string[]>([]);
  async function run(apply: boolean, broad = all) {
    work(true);
    warn([]);
    tell("Checking Discord roles…");
    const failed: Failure[] = [];
    try {
      for (let i = 0; i < 48; i++) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) throw Error("Sign in as commissioner.");
        const r = await fetch("/api/genesis/team-style", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + session.access_token,
          },
          body: JSON.stringify({
            action: apply ? "apply" : "review",
            all: broad,
            skip: failed.map((f) => f.id),
          }),
          cache: "no-store",
        });
        const result = await r.json();
        if (!r.ok) throw Error(result.error || "Review again to resume.");
        const next: Review = result;
        set(next);
        failed.push(...(next.failed ?? []));
        warn(failed.map((f) => f.message));
        if (!apply || !next.remaining) {
          tell(
            !apply
              ? "Review complete. No changes made."
              : next.verified === next.total
                ? "All team roles verified in Discord."
                : "Update finished. Review remaining roles below.",
          );
          return;
        }
        tell(
          "Updating team roles… Keep this page open." +
            (next.wait ? " Waiting for Discord." : ""),
        );
        if (next.wait) await new Promise((r) => setTimeout(r, next.wait));
      }
      tell("Review roles to resume the update.");
    } catch (e) {
      tell(
        e instanceof Error
          ? e.message
          : "Check the connection and review again.",
      );
    } finally {
      work(false);
    }
  }
  return (
    <div style={{ marginBlock: 16 }}>
      <button type="button" disabled={busy} onClick={() => run(false)}>
        Review Team Styles
      </button>
      <p role="status" aria-live="polite">
        {status}
      </p>
      {data && (
        <>
          <strong>
            {data.branded} of {data.total} team roles verified across{" "}
            {data.schools} schools
          </strong>
          <p>
            Apply primary colors and transparent logos. Anyone can mention a
            school. Team members stay in the regular member list.
          </p>
          <p>
            {data.active} of {data.assigned} active teams ready for automatic
            reassignment. {data.tech.join(" · ")}
          </p>
          <p>
            {data.extras} roles have extra permissions. Remove only Mention
            Everyone, Create Expressions and Create Events for the selected
            teams.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && data.remaining) void run(true);
            }}
          >
            <select
              aria-label="Permission cleanup"
              value={all ? "all" : "tech"}
              disabled={busy}
              onChange={(e) => {
                const broad = e.target.value === "all";
                scope(broad);
                set(undefined);
                void run(false, broad);
              }}
            >
              <option value="tech">Georgia Tech And Virginia Tech Only</option>
              <option value="all">All College Team Roles</option>
            </select>
            <button
              className="wp-main"
              type="submit"
              disabled={busy || !data.remaining}
            >
              Apply Team Styles And Cleanup
            </button>
          </form>
          {!!errors.length && <p role="alert">{errors.join(" • ")}</p>}
          {!!data.blocked.length && (
            <p>Skipped for safety · {data.blocked.join(" • ")}</p>
          )}
          <details>
            <summary>
              Reassignment Checks ({data.issues.length} Flagged)
            </summary>
            <p>{data.issues.join(" • ") || "All school mappings ready."}</p>
          </details>
          <details>
            <summary>Excluded Roles</summary>
            <p>{data.other.join(" • ")}</p>
          </details>
        </>
      )}
    </div>
  );
}
