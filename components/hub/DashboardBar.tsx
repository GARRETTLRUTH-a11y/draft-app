"use client";
import { playerMode } from "@/lib/dashboardMode";
import Link from "next/link";
import "./dashboard.css";

export function DashboardBar({
  admin = false,
  canManage = false,
  room = false,
}: {
  admin?: boolean;
  canManage?: boolean;
  room?: boolean;
}) {
  return (
    <div className={"gd-bar " + (admin ? "gd-admin" : "gd-player")}>
      <div className="gd-identity">
        <span className="gd-mark" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            {admin ? (
              <>
                <path d="M12 2 21 6v6q0 6-9 10Q3 18 3 12V6Z" />
                <path d="m8 12 3 3 5-6" />
              </>
            ) : (
              <>
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2z" />
              </>
            )}
          </svg>
        </span>
        <div>
          <small>Genesis Dynasty{admin ? " · Live Controls" : ""}</small>
          <strong>{admin ? "Commissioner" : "Player"} Dashboard</strong>
        </div>
      </div>
      {canManage && (
        <div role="group" aria-label="Switch dashboard" className="gd-switch">
          <Link
            href="/"
            onClick={(e) => {
              e.preventDefault();
              playerMode();
              location.assign("/");
            }}
            aria-current={!admin ? "page" : undefined}
          >
            Player
          </Link>
          <Link href="/commissioner" aria-current={admin ? "page" : undefined}>
            Commissioner
          </Link>
        </div>
      )}
      {!canManage && room && (
        <Link className="gd-home" href="/">
          Player Home →
        </Link>
      )}
    </div>
  );
}
