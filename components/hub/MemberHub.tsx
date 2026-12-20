"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { SeasonData } from "@/lib/season";
import { Hub } from "./Hub";

// Reads use the signed-in member's Supabase permissions, just like the season room.
export function MemberHub({ seasonId }: { seasonId?: string }) {
  const [state, setState] = useState<{
    room: SeasonData;
    id: string;
    owner: boolean;
    viewer?: string;
  } | null>(null);
  const [error, setError] = useState("");
  const path = seasonId
    ? "/season/room/" + encodeURIComponent(seasonId) + "/hub"
    : "/";
  useEffect(() => {
    let active = true;
    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!active) return;
      if (!user) {
        setError("Sign in to open your league.");
        return;
      }
      let id = seasonId;
      if (!id) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!active || !session) return;
        const response = await fetch("/api/genesis/home", {
          headers: { Authorization: "Bearer " + session.access_token },
          cache: "no-store",
        });
        if (response.ok) id = (await response.json()).id;
        if (!active) return;
        if (!id) {
          setError("This room is unavailable for your account.");
          return;
        }
      }
      const [season, link] = await Promise.all([
        supabase
          .from("seasons")
          .select("season_data,user_id")
          .eq("id", id)
          .maybeSingle(),
        supabase
          .from("discord_links")
          .select("discord_user_id")
          .eq("user_id", user.id)
          .maybeSingle(),
      ]);
      if (!active) return;
      if (!season.data?.season_data) {
        setError("This room is unavailable for your account.");
        return;
      }
      setState({
        id,
        room: season.data.season_data,
        owner: season.data.user_id === user.id,
        viewer: link.data?.discord_user_id,
      });
    }
    load().catch(() => {
      if (active) setError("Unable to load the league. Try again.");
    });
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
    };
  }, [seasonId]);
  if (state)
    return (
      <Hub
        key={state.id}
        initialRoom={state.room}
        live={{ seasonId: state.id, owner: state.owner, viewer: state.viewer }}
      />
    );
  return (
    <main className="min-h-screen bg-neutral-950 px-6 py-24 text-center text-white">
      <h1 className="text-2xl font-bold">{error || "Loading league…"}</h1>
      {error && (
        <div className="mt-6 flex justify-center gap-6 text-amber-300">
          <Link href={"/login?redirect=" + encodeURIComponent(path)}>
            Sign in
          </Link>
          <Link href="/league">My leagues</Link>
        </div>
      )}
    </main>
  );
}
