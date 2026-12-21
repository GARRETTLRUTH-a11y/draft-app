"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { restoreLeagueSection } from "@/lib/leagueNavigation";
import { supabase } from "@/lib/supabaseClient";
import type { SeasonData } from "@/lib/season";
import { Hub } from "./Hub";
import type { MemberWeek } from "@/lib/memberWeek";
import "./genesis.css";

// Reads use the signed-in member's Supabase permissions, just like the season room.
export function MemberHub({
  seasonId,
  genesis = !seasonId,
}: {
  seasonId?: string;
  genesis?: boolean;
}) {
  const [state, setState] = useState<{
    room: SeasonData;
    id: string;
    version: string;
    owner: boolean;
    viewer?: string;
    commissioner: boolean;
    playerName?: string;
    week?: MemberWeek;
    guild?: string;
  } | null>(null);
  const [error, setError] = useState("");
  const path = seasonId
    ? "/season/room/" + encodeURIComponent(seasonId) + "/hub"
    : "/";
  useEffect(() => {
    let active = true;
    let loading = false;
    let last = 0;
    function refresh() {
      if (
        !active ||
        loading ||
        (last > 0 && (document.hidden || Date.now() - last < 1500))
      )
        return;
      loading = true;
      last = Date.now();
      load()
        .catch(() => {
          if (active) setError("Unable to load the league. Try again.");
        })
        .finally(() => {
          loading = false;
        });
    }
    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!active) return;
      if (!user || user.is_anonymous) {
        setError("Sign in to open your league.");
        return;
      }
      if (genesis) restoreLeagueSection();
      let id = seasonId;
      let commissioner = false;
      let token = "";
      if (genesis || !id) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!active) return;
        if (!session) return setError("Sign in again to open Genesis.");
        token = session.access_token;
        const response = await fetch("/api/genesis/home", {
          headers: { Authorization: "Bearer " + session.access_token },
          cache: "no-store",
        });
        const result = response.ok ? await response.json() : null;
        if (!active) return;
        commissioner = !!result?.commissioner;
        id = result?.id;
        if (!id || (seasonId && id !== seasonId)) {
          setError("This room is unavailable for your account.");
          return;
        }
      }
      const [season, link, participant] = await Promise.all([
        supabase
          .from("seasons")
          .select("season_data,user_id,updated_at")
          .eq("id", id)
          .maybeSingle(),
        supabase
          .from("discord_links")
          .select("discord_user_id")
          .eq("user_id", user.id)
          .maybeSingle(),
        genesis
          ? supabase
              .from("season_participants")
              .select("player_name")
              .eq("season_id", id)
              .eq("user_id", user.id)
              .maybeSingle()
          : null,
      ]);
      if (!active) return;
      if (!season.data?.season_data) {
        setError("This room is unavailable for your account.");
        return;
      }
      setError("");
      const version = season.data.updated_at;
      const playerName = participant?.data?.player_name;
      const current = {
        id,
        version,
        room: season.data.season_data,
        owner: season.data.user_id === user.id,
        viewer: link.data?.discord_user_id,
        playerName,
        commissioner: commissioner && season.data.user_id === user.id,
      };
      // Keep the current schedule in place when focus returns from Discord.
      setState((previous) => ({
        ...current,
        guild: previous?.id === id ? previous.guild : undefined,
        week:
          previous?.id === id &&
          previous.version === version &&
          previous.playerName === playerName
            ? previous.week
            : undefined,
      }));
      if (!token) return;
      const weekly = await fetch("/api/genesis/home?weekly=1", {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (!active || weekly?.id !== id) return;
      const aligned =
        weekly.updatedAt === season.data.updated_at &&
        weekly.week?.year === season.data.season_data.seasonYear &&
        weekly.week?.stage === season.data.season_data.currentWeek;
      setState((s) =>
        s && s.id === id
          ? {
              ...s,
              guild: weekly.guild,
              week: aligned ? weekly.week : undefined,
            }
          : s,
      );
    }
    refresh();
    if (genesis) {
      window.addEventListener("focus", refresh);
      window.addEventListener("pageshow", refresh);
      document.addEventListener("visibilitychange", refresh);
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        active = false;
        setState(null);
        setError("Sign in to open your league.");
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [seasonId, genesis]);
  if (state && !error)
    return (
      <Hub
        key={state.id}
        initialRoom={state.room}
        genesis={genesis}
        weekTools={state.commissioner}
        memberWeek={state.week}
        playerName={state.playerName}
        live={{
          seasonId: state.id,
          owner: !genesis && state.owner,
          viewer: state.viewer,
          guild: state.guild,
        }}
      />
    );
  return (
    <main
      className={
        genesis
          ? "genesis pl-entry"
          : "min-h-screen bg-neutral-950 px-6 py-24 text-center text-white"
      }
    >
      <div>
        {genesis && (
          <div className="genesis">
            <span
              role="img"
              aria-label="Genesis Dynasty"
              className="genesis-logo mx-auto mb-8"
            />
          </div>
        )}
        <h1 className="text-2xl font-bold">
          {genesis
            ? error
              ? "League access"
              : "Loading league…"
            : error || "Loading league…"}
        </h1>
        {genesis && error && (
          <p>{error} Use the account that claimed your team.</p>
        )}
        {error && (
          <div className="mt-6 flex justify-center gap-6 text-amber-300">
            <Link
              className={genesis ? "pl-go" : undefined}
              href={
                "/login?redirect=" +
                encodeURIComponent(
                  path +
                    (genesis &&
                    typeof window !== "undefined" &&
                    /^#(picks|draft|weekly)(\/[a-zA-Z0-9_-]+)?$/.test(
                      window.location.hash,
                    )
                      ? window.location.hash
                      : ""),
                )
              }
            >
              Sign in
            </Link>
            <Link href="/league">My leagues</Link>
          </div>
        )}
      </div>
    </main>
  );
}
