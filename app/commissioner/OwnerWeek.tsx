"use client";
import { WeeklyRepost } from "./WeeklyRepost";
import { JoinAlerts } from "./JoinSettings";
import { PvpStatus } from "./PvpStatus";
import { InviteDesk } from "./InviteDesk";
import "../onboarding/onboarding.css";
import { Operations } from "./Operations";
import dynamic from "next/dynamic";
import { Rulings } from "./Rulings";
import { useInbox, Inbox } from "../history/Archive";
import { remember, remembered, modeTab } from "@/lib/dashboardMode";
import { restoreLeagueSection } from "@/lib/leagueNavigation";
import { Rules } from "../rules/Rules";
import "../rules/rules.css";
import { CheckIns } from "./CheckIns";
import { RosterPanel } from "./RosterPanel";
import { useEffect, useState } from "react";
import Link from "next/link";
import { browserSession, supabase } from "@/lib/supabaseClient";
import { DashboardBar } from "@/components/hub/DashboardBar";
import { WeekPrep } from "./WeekPrep";

const WarRoom = dynamic(() => import("./WarRoom"), { ssr: false });

export function OwnerWeek() {
  const [mode, setMode] = useState("weekly");
  const [visitedRules, keepRules] = useState(false);
  const draft = mode === "draft";
  const [account, identify] = useState("");
  const desk = useInbox();
  const pending =
    desk.result?.queue.filter((r) => r.status === "pending").length ?? 0;
  const weekly = desk.result?.notices.length ?? 0;
  const alerts = pending + weekly;
  useEffect(() => {
    restoreLeagueSection();
    const sync = () => {
      const tab = modeTab(
        location.hash.slice(1) || (account && remembered(account)) || "weekly",
      );
      if (tab === "rules") keepRules(true);
      setMode(tab);
      remember(account, tab);
    };
    const timer = setTimeout(sync, 0);
    window.addEventListener("hashchange", sync);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("hashchange", sync);
    };
  }, [account]);
  const [personal, setPersonal] = useState(false);
  const [room, setRoom] = useState("");
  const [access, setAccess] = useState<
    "checking" | "owner" | "login" | "denied" | "error"
  >("checking");
  useEffect(() => {
    let active = true;
    let revision = 0;
    let user: string | undefined;
    let timer: number | undefined;
    async function check() {
      const latest = ++revision;
      const session = await browserSession();
      if (!active || latest !== revision) return;
      user = session?.user.id;
      if (!session) return setAccess("login");
      const response = await fetch("/api/genesis/home?desk=1", {
        headers: { Authorization: "Bearer " + session.access_token },
        cache: "no-store",
      });
      const data = response.ok ? await response.json() : null;
      if (!active || latest !== revision) return;
      if (active && data?.commissioner && data.id) {
        setPersonal(data.warRoom === true);
        identify(session.user.id);
        setRoom(
          "/season/room/" + encodeURIComponent(data.id) + "?view=commissioner",
        );
      }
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
      if (active && revision === 1) setAccess("error");
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_IN" && session && session.user.id !== user) {
        revision++;
        setAccess("checking");
        identify("");
        setRoom("");
        window.clearTimeout(timer);
        timer = window.setTimeout(
          () =>
            void check().catch(() => {
              if (active) setAccess("error");
            }),
          0,
        );
      }
      if (event === "SIGNED_OUT") {
        revision++;
        user = undefined;
        identify("");
        setRoom("");
        window.clearTimeout(timer);
        setAccess("login");
      }
    });
    return () => {
      active = false;
      window.clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, []);
  if (access === "owner" && room)
    return (
      <>
        <h1 className="sr-only">Commissioner dashboard</h1>
        <DashboardBar admin canManage />
        <a className="ob-invite" href="#onboarding" aria-current={mode === "onboarding" ? "page" : undefined}>
          <span aria-hidden="true">＋</span> Invite New Player
        </a>
        <JoinAlerts key={account} account={account} />
        <div className="gd-modes" role="group" aria-label="Commissioner tools">
          {[
            "Weekly tools",
            "Operations",
            "War Room",
            "Inbox",
            "PvP Status",
            "Rulings",
            "RTA",
            "Coaches",
            "Rules",
            "Draft",
          ].map((text, i) => {
            const key = [
              "weekly",
              "operations",
              "war-room",
              "inbox",
              "pvp-status",
              "rulings",
              "rta",
              "coaches",
              "rules",
              "draft",
            ][i];
            if (key === "war-room" && !personal) return null;
            return (
              <button
                type="button"
                key={key}
                aria-pressed={mode === key}
                onClick={() => {
                  if (key === "rules") keepRules(true);
                  remember(account, key);
                  setMode(key);
                  history.replaceState(null, "", "#" + key);
                }}
              >
                {text}
                {key === "inbox" && alerts > 0 && (
                  <b className="gd-count">{alerts}</b>
                )}
              </button>
            );
          })}
        </div>
        {mode === "onboarding" && <InviteDesk key={account} account={account} room={room} />}
        {mode === "operations" && <Operations />}
        {mode === "war-room" && personal && (
          <WarRoom key={account} account={account} />
        )}
        {mode === "inbox" && <Inbox desk={desk} />}
        {mode === "pvp-status" && <PvpStatus key={account} account={account} />}
        {mode === "rulings" && <Rulings refreshInbox={desk.refresh} />}
        {mode === "rta" && <CheckIns refreshInbox={desk.refresh} />}
        {visitedRules && (
          <div className="g-rulebook rb-console" hidden={mode !== "rules"}>
            <Rules admin />
          </div>
        )}
        {mode === "coaches" && <RosterPanel room={room} stories={desk.result?.stories} refreshArchive={desk.refresh} />}
        {(mode === "weekly" || (mode === "war-room" && !personal)) && (
          <div>
            <a className="gd-alerts" href="#inbox">
              <strong>Notification center →</strong>
              <span>
                {desk.error
                  ? "Check inbox connection"
                  : desk.result
                    ? pending +
                      " awaiting review · " +
                      weekly +
                      " weekly alerts"
                    : "Checking for updates…"}
              </span>
            </a>
            <div className="gd-tools gd-jumps">
              <div>
                <a href="#operations">Operations &amp; alerts</a>
                <a href="/history#season-summary">Season Summary</a>
                <a href="/history#cfb-hall-of-fame">CFB Hall of Fame</a>
                <a href="/history#coach-graveyard">Coach Graveyard</a>
                <a href="#rulings">Disconnect / Commissioner ruling</a>
                <a href="#rta">Extensions &amp; Discord</a>
                <a href="#post-advance">Week opener &amp; lines</a>
              </div>
            </div>
            <a
              href="#rta"
              className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/50 bg-amber-300/10 p-4 text-amber-200"
            >
              <strong>Manage team RTA →</strong>
              <span className="text-sm">
                Post status · Advance time · Extensions · Team check-ins
              </span>
            </a>
            <WeekPrep preview={false} />
            <div className="gd-tools"><h2>Film Room</h2>
            <Link className="gh-btn" href="/film-vault?manage=1">Review Play of the Week →</Link></div>
            <WeeklyRepost />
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
            mode !== "weekly"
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
