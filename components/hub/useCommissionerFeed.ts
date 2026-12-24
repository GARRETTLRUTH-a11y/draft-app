"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { browserSession, supabase } from "@/lib/supabaseClient";
import { restoreLeagueSection } from "@/lib/leagueNavigation";
export function useCommissionerFeed<Result>(
  endpoint:
    | "/api/genesis/room"
    | "/api/genesis/coach"
    | `/api/genesis/coach?view=${number}`
    | "/api/genesis/newsroom"
    | "/api/genesis/archive"
    | "/api/genesis/rulings"
    | "/api/genesis/home?weekly=1"
    | "/api/genesis/history"
    | "/api/genesis/images"
    | "/api/genesis/stats"
    | "/api/genesis/gameday"
    | "/api/genesis/sportscenter"
    | "/api/genesis/programs"
    | "/api/genesis/insights"
    | "/api/genesis/operations"
    | "/api/genesis/war-room"
    | "/api/genesis/contacts"
    | "/api/genesis/rules"
    | "/api/genesis/markets"
    | "/api/genesis/coaches"
    | `/api/genesis/gameday?week=${number}`
    | `/api/genesis/sportscenter?week=${number}`
    | "/api/genesis/awards"
    | `/api/genesis/awards?week=${number}`
    | "/api/genesis/legacy"
    | "/api/genesis/legacy?view=case"
    | "/api/genesis/commissioner"
    | "/api/genesis/launch"
    | "/api/genesis/preview"
    | "/api/genesis/recruiting"
    | `/api/genesis/recruiting?week=${number}&classes=1`
    | "/api/genesis/teams"
    | "/api/genesis/sportsbook",
  autoRefresh = true,
) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [login, setLogin] = useState(false);
  const [busy, setBusy] = useState(true);

  const currentUser = useRef<string | null>(null);
  const active = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);

    setError("");
    setLogin(false);
    try {
      const session = await browserSession();
      if (controller.signal.aborted) return;
      if (!session) {
        setResult(null);
        setLogin(true);
        return;
      }
      if (
        ["/history", "/newsroom", "/recruiting"].includes(
          window.location.pathname,
        )
      )
        restoreLeagueSection();
      currentUser.current = session.user.id;
      const r = await fetch(endpoint, {
        headers: { authorization: "Bearer " + session.access_token },
        cache: "no-store",
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;
      if (r.status === 401) {
        setResult(null);
        setLogin(true);
        return;
      }
      if (r.status === 403 && endpoint === "/api/genesis/room") {
        setResult(null);
        window.location.replace("/coach");
        return;
      }
      const body = await r.json();
      if (controller.signal.aborted) return;
      if (!r.ok) {
        setResult(null);
        setError(body.error || "Could not verify this snapshot.");
        return;
      }
      setResult(body);
      return body as Result;
    } catch {
      if (!controller.signal.aborted) {
        setResult(null);
        setError("Check your connection and retry.");
      }
    } finally {
      if (controller === active.current) {
        active.current = null;
        setBusy(false);
      }
    }
  }, [endpoint]);
  useEffect(() => {
    function visible() {
      if (autoRefresh && document.visibilityState === "visible") void refresh();
    }
    const first = setTimeout(refresh, 0);
    const timer = setInterval(visible, 300000);
    document.addEventListener("visibilitychange", visible);
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        event === "SIGNED_IN" &&
        session &&
        session.user.id !== currentUser.current
      ) {
        active.current?.abort();
        active.current = null;
        setResult(null);
        currentUser.current = session.user.id;
        setTimeout(refresh, 0);
      }
      if (event === "SIGNED_OUT") {
        currentUser.current = null;
        active.current?.abort();
        active.current = null;
        setResult(null);
        setLogin(true);
        setBusy(false);
      }
    });
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", visible);
      active.current?.abort();
      active.current = null;
    };
  }, [refresh, autoRefresh]);

  return {
    result,
    busy,
    login,
    error,
    refresh,
    replace: (next: Result) => {
      active.current?.abort();
      active.current = null;
      setBusy(false);
      setResult(next);
    },
  };
}
