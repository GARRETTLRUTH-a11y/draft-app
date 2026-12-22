"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
export function useTargets(team: string, year: number, enabled = true) {
  const local = "genesis:league:watch:" + year + ":" + team;
  const key = enabled ? local : "genesis:preview:watch:" + year + ":" + team;
  const url =
    "/api/genesis/watchlist?school=" +
    encodeURIComponent(team) +
    "&year=" +
    year;
  const [saved, set] = useState(new Set<string>());
  const [version, revision] = useState(-1),
    [failed, warn] = useState(false),
    [writing, wait] = useState(false);
  useEffect(() => {
    let active = true;
    const read = async () => {
      const session = (await supabase.auth.getSession()).data.session;
      const headers = { authorization: "Bearer " + session?.access_token };
      const result =
        enabled && session
          ? await fetch(url, { headers, cache: "no-store" }).catch(() => null)
          : null;
      if (!active) return;
      if (enabled && (!result || !result.ok)) {
        warn(true);
        return;
      }
      const state = result ? await result.json() : { version: 0, ids: [] };
      let ids: string[] = state.ids;
      if (!state.version) {
        try {
          const items = JSON.parse(localStorage.getItem(key) || "[]");
          if (Array.isArray(items))
            ids = items
              .filter((x) => typeof x === "string" && /^(hs|tr)\d+$/.test(x))
              .slice(0, 500);
        } catch {}
      }
      if (!active) return;
      set(new Set(ids));
      revision(state.version);
      warn(false);
    };
    read().catch(() => {
      if (active) warn(true);
    });
    return () => {
      active = false;
    };
  }, [url, key, enabled]);
  async function toggle(id: string) {
    if (writing || version < 0) return;
    const next = new Set(saved);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    wait(true);
    try {
      if (enabled) {
        const s = (await supabase.auth.getSession()).data.session;
        if (!s) throw Error();
        const res = await fetch(url, {
          method: "PUT",
          headers: {
            authorization: "Bearer " + s.access_token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ version, ids: [...next] }),
        });
        if (!res.ok) throw Error();
        revision((await res.json()).version);
      } else localStorage.setItem(key, JSON.stringify([...next]));
      set(next);
      warn(false);
    } catch {
      warn(true);
    } finally {
      wait(false);
    }
  }
  return { saved, failed, writing: writing || version < 0, toggle };
}
