"use client";
import { restoreLeagueSection } from "@/lib/leagueNavigation";
import { Rules } from "../rules/Rules";
import "../rules/rules.css";
import { CheckIns } from "./CheckIns";
import { RosterPanel } from "./RosterPanel";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { DashboardBar } from "@/components/hub/DashboardBar";
import { WeekPrep } from "./WeekPrep";

export function OwnerWeek() {
  const [mode, setMode] = useState("weekly");
  const [visitedRules, keepRules] = useState(false);
  const draft = mode === "draft";
  useEffect(() => {
    restoreLeagueSection();
    const sync = () => {
      if (location.hash === "#rules") keepRules(true);
      setMode(
        location.hash === "#rules"
          ? "rules"
          : location.hash === "#rta"
            ? "rta"
            : location.hash === "#coaches"
              ? "coaches"
              : location.hash === "#draft"
                ? "draft"
                : "weekly",
      );
    };
    const id = setTimeout(sync, 0);
    window.addEventListener("hashchange", sync);
    return () => {
      clearTimeout(id);
      window.removeEventListener("hashchange", sync);
    };
  }, []);
  const [room, setRoom] = useState("");
  const [access, setAccess] = useState<
    "checking" | "owner" | "login" | "denied" | "error"
  >("checking");
  useEffect(() => {
    let active = true;
    async function check() {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!active) return;
      if (!session) return setAccess("login");
      const response = await fetch("/api/genesis/home", {
        headers: { Authorization: "Bearer " + session.access_token },
        cache: "no-store",
      });
      const data = response.ok ? await response.json() : null;
      if (active && data?.commissioner && data.id)
        setRoom(
          "/season/room/" + encodeURIComponent(data.id) + "?view=commissioner",
        );
      if (active)
        setAccess(
          data?.commissioner
            ? "owner"
            : response.status >= 500
              ? "error"
              : "denied",
        );
    }
    void check().catch(() => {
      if (active) setAccess("error");
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        active = false;
        setAccess("login");
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);
  if (access === "owner" && room)
    return (
      <>
        <h1 className="sr-only">Commissioner dashboard</h1>
        <DashboardBar admin canManage />
        <div className="gd-modes" role="group" aria-label="Commissioner tools">
          {["Weekly tools", "RTA", "Coaches", "Rules", "Draft"].map(
            (text, i) => {
              const key = ["weekly", "rta", "coaches", "rules", "draft"][i];
              return (
                <button
                  type="button"
                  key={key}
                  aria-pressed={mode === key}
                  onClick={() => {
                    if (key === "rules") keepRules(true);
                    setMode(key);
                    history.replaceState(null, "", "#" + key);
                  }}
                >
                  {text}
                </button>
              );
            },
          )}
        </div>
        {mode === "rta" && <CheckIns />}
        {visitedRules && (
          <div className="g-rulebook rb-console" hidden={mode !== "rules"}>
            <Rules admin />
          </div>
        )}
        {mode === "coaches" && <RosterPanel room={room} />}
        {mode === "weekly" && (
          <div>
            <a
              href="#rta"
              className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/50 bg-amber-300/10 p-4 text-amber-200"
            >
              <strong>Manage team RTA →</strong>
              <span className="text-sm">
                Mark ready · Vacation · No response
              </span>
            </a>
            <WeekPrep preview={false} />
            <div className="gd-tools">
              <h2>League management</h2>
              <div>
                <Link href={room}>Manage season</Link>
                <Link href={room + "#matchup-form"}>Manual line controls</Link>
              </div>
            </div>
          </div>
        )}
        <div hidden={!draft} className="gd-tools">
          <h2>Draft room</h2>
          <div>
            <Link href="/#draft">Team assignments</Link>
            <Link href="/rooms">Saved drafts</Link>
            <Link href="/create">New draft</Link>
          </div>
        </div>
      </>
    );
  return (
    <div className="wp-panel" role="status">
      {access === "checking" ? (
        "Checking commissioner access…"
      ) : access === "error" ? (
        "Unable to verify access. Refresh to retry."
      ) : access === "login" ? (
        <Link
          className="gh-btn"
          href={
            mode === "rta" || mode === "rules"
              ? "/login?redirect=%2Fcommissioner%23" + mode
              : "/login?redirect=/commissioner"
          }
        >
          Sign in as commissioner
        </Link>
      ) : (
        "Only the Genesis room owner can prepare or publish a week."
      )}
    </div>
  );
}
