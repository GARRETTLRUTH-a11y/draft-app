"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { WeekPrep } from "./WeekPrep";

export function OwnerWeek() {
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
  if (access === "owner") return <WeekPrep preview={false} />;
  return (
    <div className="wp-panel" role="status">
      {access === "checking" ? (
        "Checking commissioner access…"
      ) : access === "error" ? (
        "Unable to verify access. Refresh to retry."
      ) : access === "login" ? (
        <Link className="gh-btn" href="/login?redirect=/commissioner">
          Sign in as commissioner
        </Link>
      ) : (
        "Only the Genesis room owner can prepare or publish a week."
      )}
    </div>
  );
}
