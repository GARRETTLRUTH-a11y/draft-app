"use client";
import { PlayerLink } from "./PlayerLink";
import Link from "next/link";
import { useRef, useState, useEffect } from "react";
import { remembered, playerMode } from "@/lib/dashboardMode";
import { supabase } from "@/lib/supabaseClient";
import { Directory } from "./Directory";
import { directory } from "./sections";
import "./hub.css";
import "./genesis.css";
import "./player.css";
import "./navigation.css";

const icons = {
  home: "M3 10 12 3l9 7v11h-6v-7H9v7H3Z",
  weekly: "M8 4H4v17h16V4h-4M9 2h6v4H9ZM8 13l3 3 5-6",
  picks:
    "M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4ZM16 5v2m0 4v2m0 4v2M6 15l6-6M6 9h.1M12 15h.1",
  news: "M5 3h16v15a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V8h3v10M9 7h8v4H9ZM9 15h8M9 18h5",
  more: "M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}
export function PlayerNav({
  active,
  checkIn,
  room = false,
}: {
  active: string;
  checkIn: string;
  room?: boolean;
}) {
  const [admin, activeMode] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    async function check() {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const tab = session && remembered(session.user.id);
      if (!tab || !session) {
        if (alive) activeMode(null);
        return;
      }
      const response = await fetch("/api/genesis/home", {
        headers: { Authorization: "Bearer " + session.access_token },
        cache: "no-store",
      });
      const valid = response.ok && (await response.json()).commissioner;
      if (alive) activeMode(valid ? tab : null);
    }
    const verify = () =>
      void check().catch(() => {
        if (alive) activeMode(null);
      });
    verify();
    window.addEventListener("pageshow", verify);
    window.addEventListener("storage", verify);
    return () => {
      alive = false;
      window.removeEventListener("pageshow", verify);
      window.removeEventListener("storage", verify);
    };
  }, []);
  const root = room ? "/" : "";
  const sheet = useRef<HTMLDialogElement>(null);
  const main = [
    [
      "home",
      admin ? "Admin" : "Home",
      admin ? "/commissioner#" + admin : root + "#home",
    ],
    ["weekly", "RTA", admin ? "/commissioner#rta" : checkIn],
    ["picks", "Betting", root + "#picks"],
    ["news", "News", "/newsroom"],
  ] as const;
  const desktop = [
    ...main,
    ["teams", "Teams", "/teams"],
    ["contacts", "Contacts", "/contacts"],
  ] as const;
  const current = (id: string) =>
    active === id ? ("page" as const) : undefined;
  function openMenu() {
    sheet.current?.showModal();
    if (window.matchMedia("(pointer:fine)").matches)
      sheet.current?.querySelector("input")?.focus();
  }
  return (
    <>
      <header className="gh-top pl-top">
        <div className="gh-wrap gh-bar">
          <PlayerLink
            href={main[0][2]}
            className="genesis-logo"
            aria-label="Genesis Dynasty home"
          />
          <nav aria-label="League sections">
            {desktop.map(([id, label, url]) => (
              <PlayerLink
                key={id}
                href={url}
                aria-current={current(id)}
                title={id === "weekly" ? "Ready To Advance" : undefined}
              >
                {label}
              </PlayerLink>
            ))}
          </nav>
          <button
            type="button"
            aria-haspopup="dialog"
            className="gn-more"
            data-selected={!desktop.some(([id]) => id === active)}
            onClick={openMenu}
          >
            <Icon name="more" /> More
          </button>
          <div className="gn-shortcuts">
            <PlayerLink href="/teams" aria-current={current("teams")}>
              Teams
            </PlayerLink>
            <PlayerLink href="/contacts" aria-current={current("contacts")}>
              Contacts
            </PlayerLink>
          </div>
        </div>
      </header>
      {admin && room && active !== "weekly" && (
        <div className="gh-wrap gn-admin">
          <PlayerLink href={"/commissioner#" + admin}>
            Commissioner dashboard ←
          </PlayerLink>
          <PlayerLink href="/commissioner#inbox">Inbox</PlayerLink>
          <Link href="/" onClick={playerMode}>
            Switch to player
          </Link>
        </div>
      )}
      <nav className="gn-dock" aria-label="Player navigation">
        {main.map(([id, label, url]) => (
          <PlayerLink
            key={id}
            href={url}
            aria-current={current(id)}
            aria-label={id === "weekly" ? "RTA · Ready To Advance" : undefined}
          >
            <Icon name={id} />
            {label}
          </PlayerLink>
        ))}
        <button
          type="button"
          aria-haspopup="dialog"
          data-selected={!main.some(([id]) => active === id)}
          onClick={openMenu}
        >
          <Icon name="more" />
          More
        </button>
      </nav>
      <Directory
        dialog={sheet}
        title="League directory"
        sections={directory(root)}
      />
    </>
  );
}
