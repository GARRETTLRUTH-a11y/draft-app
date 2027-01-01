"use client";
import { AccountDesk } from "./AccountDesk";
import { WeeklyRepost } from "./WeeklyRepost";
import { JoinAlerts } from "./JoinSettings";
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
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { browserSession, supabase } from "@/lib/supabaseClient";
import { DashboardBar } from "@/components/hub/DashboardBar";
import { Directory } from "@/components/hub/Directory";
import {
  reports,
  type Destination,
  type Section,
} from "@/components/hub/sections";
import "./tools.css";
import { WeekPrep } from "./WeekPrep";

const DiscordDesk = dynamic(() => import("./DiscordDesk"), { ssr: false });
const WarRoom = dynamic(() => import("./WarRoom"), { ssr: false });

export function OwnerWeek() {
  const menu = useRef<HTMLDialogElement>(null);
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
      setMode(tab === "rulings" ? "pvp-status" : tab);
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
  const primary = [
    ["weekly", "Weekly", "Weekly tools"],
    ["rta", "RTA", "RTA, extensions & Discord"],
    ["pvp-status", "PvP", "PvP status & rulings"],
    ["inbox", "Inbox", "Inbox"],
  ];
  const tools: Section[] = [
    {
      title: "League setup",
      links: [
        ["#onboarding", "Invite New Player", "onboarding join settings"],
        ["#discord-settings", "Genesis Bot", "Discord settings announcements activity edited deleted messages moderation briefing scheduler tickets roles discipline commands records"],
        ["#coaches", "Coaches", "roster management"],
        ["#accounts", "Account Management", "discord email logins links duplicates repairs"],
        ["#rules", "Rulebook", "rules"],
        ["#draft", "Draft Room", "assignments"],
        [room, "Manage Season"],
      ],
    },
    {
      title: "Game management",
      links: [
        ["#operations", "Operations & Alerts"],
        [room + "#matchup-form", "Manual Line Controls", "betting odds"],
        ["/film-vault?manage=1", "Review Play of the Week", "film vault"],
        ...(personal
          ? [["#war-room", "War Room", "recruiting"] as Destination]
          : []),
      ],
    },
    reports.history,
  ];
  const active = mode === "war-room" && !personal ? "weekly" : mode;
  const selected = tools
    .flatMap((group) => group.links)
    .find(([url]) => url === "#" + active);
  if (access === "owner" && room)
    return (
      <>
        <h1 className="sr-only">Commissioner dashboard</h1>
        <DashboardBar admin canManage />
        <div
          className="gd-primary"
          role="navigation"
          aria-label="Commissioner tools"
        >
          {primary.map(([key, label, title]) => (
            <a
              key={key}
              href={"#" + key}
              aria-current={active === key ? "page" : undefined}
              title={title}
              aria-label={
                key === "inbox" && alerts
                  ? title +
                    ", " +
                    alerts +
                    (alerts === 1 ? " alert" : " alerts")
                  : title
              }
            >
              {label}
              {key === "inbox" && alerts > 0 && (
                <b className="gd-count">{alerts}</b>
              )}
            </a>
          ))}
          <button
            type="button"
            aria-haspopup="dialog"
            data-selected={!!selected}
            onClick={() => menu.current?.showModal()}
          >
            Manage
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              stroke="currentColor"
              strokeWidth="1.8"
              fill="none"
            >
              <path d="m3 6 5 5 5-5" />
            </svg>
          </button>
        </div>
        <Directory dialog={menu} title="Manage league" sections={tools} />
        {selected && (
          <div className="gd-location">
            <span>Manage</span>
            <span aria-hidden="true"> / </span>
            {selected[1]}
          </div>
        )}
        <JoinAlerts key={account} account={account} />
        {mode === "accounts" && <AccountDesk key={account} account={account} />}
        {mode === "onboarding" && (
          <InviteDesk key={account} account={account} room={room} />
        )}
        {mode === "discord-settings" && <DiscordDesk key={account} account={account} />}
        {mode === "operations" && <Operations />}
        {mode === "war-room" && personal && (
          <WarRoom key={account} account={account} />
        )}
        {mode === "inbox" && <Inbox desk={desk} />}
        {mode === "pvp-status" && (
          <Rulings key={account} refreshInbox={desk.refresh} />
        )}
        {mode === "rta" && <CheckIns refreshInbox={desk.refresh} />}
        {visitedRules && (
          <div className="g-rulebook rb-console" hidden={mode !== "rules"}>
            <Rules admin />
          </div>
        )}
        {mode === "coaches" && (
          <RosterPanel
            room={room}
            stories={desk.result?.stories}
            refreshArchive={desk.refresh}
          />
        )}
        {active === "weekly" && (
          <div>
            {(desk.error || alerts > 0) && (
              <a className="gd-attention" href="#inbox">
                <span>
                  {desk.error
                    ? "Check inbox connection"
                    : [
                        pending && pending + " awaiting review",
                        weekly &&
                          weekly +
                            " weekly " +
                            (weekly === 1 ? "alert" : "alerts"),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </span>
                Open inbox →
              </a>
            )}
            <WeekPrep preview={false} />
            <details className="gd-repost">
              <summary>Weekly Preview · Review &amp; Repost</summary>
              <WeeklyRepost />
            </details>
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
