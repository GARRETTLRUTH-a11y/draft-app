"use client";
import { DepartureEditor } from "./DepartureEditor";
import { eventKey, type Departure } from "@/lib/coachDeparture";
import { paths, type Story } from "@/lib/historyDesk";
import { TeamStyle } from "./TeamStyle";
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
type Change = Edit | { action: "syncRole"; id: number };
type Roster = {
  discord?: {
    manage: boolean | null;
    icons: boolean | null;
    audit?: { confirmed: number; linked: number; unavailable: number } | null;
    status: { id: number; label: string; linked: boolean; issue?: string }[];
  } | null;
  revision: string;
  players: Player[];
  history: CoachEvent[];
  departures?: Departure[];
};
async function request(
  update?: { revision: string; edit: Change },
  audit = false,
) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in as commissioner.");
  const res = await fetch(
    "/api/genesis/roster" + (audit ? "?check=roles" : ""),
    {
      method: update ? "PUT" : "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + session.access_token,
      },
      body: update ? JSON.stringify(update) : undefined,
      cache: "no-store",
    },
  );
  const body = await res.json();
  if (!res.ok)
    throw Error(body.error || "Refresh the roster to verify changes.");
  return body;
}
const schools = CFB_TEAMS.map((t) => t.name).sort();
export function RosterPanel({
  room,
  stories,
  refreshArchive,
}: {
  room: string;
  stories?: Story[];
  refreshArchive?: () => void;
}) {
  const [draft, openDraft] = useState<Departure>();
  const [added, markAdded] = useState<string[]>([]);
  const published = (key: string) =>
    added.includes(key) || stories?.some((s) => s.departure === key);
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
  async function checkRoles() {
    wait(true);
    warn("");
    tell("Checking each linked coach in Discord…");
    try {
      const fresh: Roster = await request(undefined, true);
      if (!fresh.discord?.audit)
        throw Error("Discord role check unavailable. Try again shortly.");
      set(fresh);
      tell("");
    } catch (e) {
      tell("");
      warn(e instanceof Error ? e.message : "Refresh and retry.");
    } finally {
      wait(false);
    }
  }
  const players = data?.players ?? [];
  const status = (p: Player) =>
    data?.discord?.status.find((r) => r.id === p.id);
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
  async function save(edit: Change, question: string, message: string) {
    if (!data || busy || !window.confirm(question)) return;
    wait(true);
    warn("");
    tell("");
    try {
      const result = await request({ revision: data.revision, edit });
      if (edit.action === "delete" && result.departure) {
        openDraft(result.departure);
        set({ ...data, players: data.players.filter((p) => p.id !== edit.id) });
      }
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
      {draft && (
        <DepartureEditor
          draft={draft}
          close={(saved) => {
            if (saved) {
              markAdded((keys) => [...keys, draft.key]);
              tell(draft.name + " published in the Coach Graveyard.");
              refreshArchive?.();
            }
            openDraft(undefined);
          }}
        />
      )}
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
        Record team changes here after making them in the game. The bot checks
        for new teams and Discord links every minute. It creates missing school
        roles without extra permissions and verifies the new role before
        removing the previous one.
      </p>
      <div className="wp-row">
        <Link href={room + "#team-roles"}>Manage Discord Roles →</Link>
        <button
          type="button"
          disabled={busy || !data || moving !== undefined}
          onClick={checkRoles}
        >
          Check Discord Roles
        </button>
        <button disabled={busy} onClick={() => window.location.reload()}>
          Refresh roster
        </button>
      </div>
      {data?.discord && (
        <p>
          New roles use school colors.{" "}
          {data.discord.icons === true
            ? "Transparent school logos are enabled."
            : data.discord.icons === false
              ? "Discord hasn’t enabled role icons for this server. Logos will apply to new roles once available."
              : "Role icon availability is unconfirmed."}
        </p>
      )}
      {data?.discord && <TeamStyle />}
      {data?.discord?.audit && (
        <p className="wp-receipt" role="status">
          Discord confirmed the correct school role for{" "}
          {data.discord.audit.confirmed} of {data.discord.audit.linked} linked
          coaches.{" "}
          {data.discord.audit.unavailable
            ? data.discord.audit.unavailable +
              " could not be checked. Try again shortly. "
            : ""}
          This check makes no changes.
        </p>
      )}
      {data && data.discord?.manage === false && (
        <p className="wp-alert">
          Discord setup required. Give the Genesis bot Manage Roles and move its
          role above team roles, below staff. Pending changes retry
          automatically.
        </p>
      )}
      {data && data.discord?.manage == null && (
        <p className="wp-alert">
          Couldn’t check Discord roles. Refresh to retry.
        </p>
      )}
      {error && (
        <p role="alert" className="wp-alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="wp-receipt">
          {notice}{" "}
          {added.length > 0 && (
            <Link href={paths.graveyard}>View Graveyard →</Link>
          )}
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
                  {e.action === "delete" &&
                    (published(eventKey(e)) ? (
                      <Link href={paths.graveyard}>View Graveyard →</Link>
                    ) : (
                      data.departures?.some((d) => d.key === eventKey(e)) && (
                        <button
                          type="button"
                          onClick={() =>
                            openDraft(
                              data.departures?.find(
                                (d) => d.key === eventKey(e),
                              ),
                            )
                          }
                        >
                          Add to Graveyard
                        </button>
                      )
                    ))}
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
                      {status(p)?.label ??
                        (p.role ? "Role mapped" : "Discord role needed")}
                      {status(p)?.issue &&
                      status(p)?.issue !== status(p)?.label &&
                      status(p)?.issue !== "Bot needs Manage Roles"
                        ? " · " + status(p)?.issue
                        : ""}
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
                          "? The coach keeps their account, check-ins and history. The bot will switch team roles once Discord is linked.",
                        "Team changed. Discord will sync after account linking. Verify ratings for " +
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
                    {p.team && status(p)?.linked && (
                      <button
                        type="button"
                        onClick={() =>
                          save(
                            { action: "syncRole", id: p.id },
                            "Sync the " +
                              p.team +
                              " Discord role for " +
                              p.name +
                              "?",
                            "Role sync queued. Refresh in a minute to check the result.",
                          )
                        }
                      >
                        Sync Role
                      </button>
                    )}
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
                            "? This clears their current check-in and extensions. Previous results and job history stay on file. You can add a Graveyard entry afterward.",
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
