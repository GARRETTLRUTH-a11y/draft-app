"use client";
import { ContactEditor } from "./ContactEditor";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { CFB_TEAMS } from "@/lib/cfbTeams";
import { teamKey } from "@/lib/dynasty";
import type { CoachEvent } from "@/lib/season";
import type { Edit } from "@/lib/coachJobs";
import { TeamLogo } from "@/components/School";
import "./roster.css";

type Player = {
  name: string;
  id: number;
  team?: string;
  claimed: boolean;
  role: boolean;
};
type Roster = { revision: string; players: Player[]; history: CoachEvent[] };
async function request(update?: { revision: string; edit: Edit }) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in as commissioner.");
  const res = await fetch("/api/genesis/roster", {
    method: update ? "PUT" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: update ? JSON.stringify(update) : undefined,
    cache: "no-store",
  });
  const body = await res.json();
  if (!res.ok)
    throw Error(body.error || "Refresh the roster to verify changes.");
  return body;
}
const schools = CFB_TEAMS.map((t) => t.name).sort();
export function RosterPanel({ room }: { room: string }) {
  const [editing, editContact] = useState<Player>();
  const [data, set] = useState<Roster>(),
    [name, type] = useState(""),
    [team, choose] = useState(""),
    [moving, move] = useState<number>(),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [notice, tell] = useState("");
  useEffect(() => {
    let active = true;
    request()
      .then((r) => {
        if (active) set(r);
      })
      .catch((e) => {
        if (active) warn(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  const players = data?.players ?? [];
  const available = schools.filter(
    (t) => !players.some((p) => teamKey(p.team) === teamKey(t)),
  );
  const select = (
    <select
      required
      aria-label="New school"
      value={team}
      onChange={(e) => choose(e.target.value)}
    >
      <option value="">Select school</option>
      {available.map((t) => (
        <option key={t}>{t}</option>
      ))}
    </select>
  );
  async function save(edit: Edit, question: string, message: string) {
    if (!data || busy || !window.confirm(question)) return;
    wait(true);
    warn("");
    tell("");
    try {
      await request({ revision: data.revision, edit });
      tell(message);
      type("");
      move(undefined);
      choose("");
      set(await request());
    } catch (e) {
      warn(
        e instanceof Error ? e.message : "Check the roster before retrying.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <section className="wp-panel gr-roster">
      {editing && (
        <ContactEditor
          player={editing}
          close={(message) => {
            editContact(undefined);
            if (message) tell(message);
          }}
        />
      )}
      <div className="wp-tag">Commissioner · {players.length} coaches</div>
      <div className="wp-row">
        <h2>Manage coaches</h2>
        <Link href="/contacts">Contacts →</Link>
      </div>
      <p>
        Record jobs after changing teams in the game. New coaches claim their
        school in RTA. Check the school’s Discord role before posting lines.
      </p>
      <div className="wp-row">
        <Link href={room + "#team-roles"}>Manage Discord roles →</Link>
        <button disabled={busy} onClick={() => window.location.reload()}>
          Refresh roster
        </button>
      </div>
      {error && (
        <p role="alert" className="wp-alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="wp-receipt">
          {notice}
        </p>
      )}
      {data && (
        <fieldset disabled={busy}>
          {moving === undefined && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save(
                  { action: "add", name: name.trim(), team },
                  "Add " +
                    name.trim() +
                    " at " +
                    team +
                    "? They will need to claim the school in RTA.",
                  "Coach added. Have them sign in and claim " + team + ".",
                );
              }}
            >
              <input
                required
                maxLength={48}
                placeholder="Coach name or nickname"
                aria-label="Coach name"
                value={name}
                onChange={(e) => type(e.target.value)}
              />
              {select}
              <button className="wp-main" disabled={!name.trim() || !team}>
                + Add coach
              </button>
            </form>
          )}
          <details open={!!data.history.length}>
            <summary>Coaching history · {data.history.length}</summary>
            {!data.history.length && (
              <p>New hires, job changes and departures will appear here.</p>
            )}
            {data.history
              .slice()
              .reverse()
              .map((e) => (
                <div className="gr-log" key={e.at + e.player}>
                  <strong>
                    {e.name} · {e.from ?? "Joined"} → {e.to ?? "Left league"}
                  </strong>
                  <small>
                    {e.year} · {e.label} ·{" "}
                    {new Date(e.at).toLocaleDateString("en-US", {
                      timeZone: "America/New_York",
                    })}
                  </small>
                </div>
              ))}
          </details>
          {players
            .slice()
            .sort((a, b) => (a.team || "").localeCompare(b.team || ""))
            .map((p) => (
              <article key={p.id}>
                <div className="gr-id">
                  <TeamLogo name={p.team || ""} size={34} />
                  <div>
                    <strong>
                      {p.team || "Unassigned"} · {p.name}
                    </strong>
                    <small>
                      {p.claimed ? "Claimed" : "Awaiting claim"} ·{" "}
                      {p.role ? "Role mapped" : "Discord role needed"}
                    </small>
                  </div>
                </div>
                {moving === p.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void save(
                        { action: "move", id: p.id, team },
                        "Move " +
                          p.name +
                          " from " +
                          p.team +
                          " to " +
                          team +
                          "? The coach keeps their account, check-ins and history. The old school leaves the active roster.",
                        "Team changed. Verify ratings and Discord roles for " +
                          team +
                          ".",
                      );
                    }}
                  >
                    {select}
                    <button className="wp-main" disabled={!team}>
                      Confirm job
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        move(undefined);
                        choose("");
                      }}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <div className="gr-actions">
                    {p.team && (
                      <button
                        onClick={() => {
                          warn("");
                          tell("");
                          editContact(p);
                        }}
                      >
                        Edit contact
                      </button>
                    )}
                    <button
                      onClick={() => {
                        move(p.id);
                        choose("");
                        warn("");
                        tell("");
                      }}
                    >
                      Change team
                    </button>
                    <button
                      className="gr-remove"
                      onClick={() =>
                        save(
                          { action: "delete", id: p.id },
                          "Delete " +
                            p.name +
                            " from the active roster and release " +
                            p.team +
                            "? This clears their current check-in and extensions. Previous results and job history stay on file.",
                          p.name + " removed from the active roster.",
                        )
                      }
                    >
                      Delete coach
                    </button>
                  </div>
                )}
              </article>
            ))}
        </fieldset>
      )}
    </section>
  );
}
