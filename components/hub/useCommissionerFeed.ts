"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
export function useCommissionerFeed<Result>(
  endpoint:
    | "/api/genesis/room"
    | "/api/genesis/newsroom"
    | "/api/genesis/history"
    | "/api/genesis/legacy"
    | "/api/genesis/commissioner"
    | "/api/genesis/preview"
    | "/api/genesis/recruiting"
    | "/api/genesis/teams"
    | "/api/genesis/sportsbook",
) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [login, setLogin] = useState(false);
  const [busy, setBusy] = useState(true);

  const active = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);

    setError("");
    setLogin(false);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (controller.signal.aborted) return;
      if (!session) {
        setResult(null);
        setLogin(true);
        return;
      }
      const r = await fetch(endpoint, {
        headers: { authorization: "Bearer " + session.access_token },
        cache: "no-store",
        signal: controller.signal,
      });
      const body = await r.json();
      if (controller.signal.aborted) return;
      if (r.status === 401) {
        setResult(null);
        setLogin(true);
        return;
      }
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
      if (document.visibilityState === "visible") void refresh();
    }
    const first = setTimeout(refresh, 0);
    const timer = setInterval(visible, 300000);
    document.addEventListener("visibilitychange", visible);
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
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
  }, [refresh]);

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
