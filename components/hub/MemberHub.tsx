"use client";
import { pastedInvite, resumeLogin } from "@/lib/inviteReturn";
import { attempts } from "@/lib/browserGuide";
import Link from "next/link";
import { useEffect, useState } from "react";
import { remembered } from "@/lib/dashboardMode";
import { restoreLeagueSection } from "@/lib/leagueNavigation";
import { browserSession, supabase } from "@/lib/supabaseClient";
import type { SeasonData } from "@/lib/season";
import { Hub } from "./Hub";
import type { MemberWeek } from "@/lib/memberWeek";
import "./genesis.css";
import { Splash } from "./GenesisApp";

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
    adminActive: boolean;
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
    let queued = false;
    let generation = 0;
    let account: string | undefined;
    let timerId: number | undefined;
    let stableLogin: number | undefined;
    let observed: { id: string; version: string } | undefined;
    function forceRefresh() {
      if (loading) {
        queued = true;
        return;
      }
      last = 0;
      refresh();
    }
    function refresh() {
      if (
        !active ||
        loading ||
        (last > 0 && (document.hidden || Date.now() - last < 1500))
      )
        return;
      loading = true;
      last = Date.now();
      const run = generation;
      load(run)
        .catch(() => {
          if (active && run === generation)
            setError("Unable to reconnect. Check your connection and retry.");
        })
        .finally(() => {
          loading = false;
          if (queued) {
            queued = false;
            forceRefresh();
          }
        });
    }
    async function load(run: number) {
      const session = await browserSession();
      if (!active || run !== generation) return;
      const user = session?.user;
      account = user?.id;
      if (genesis && !seasonId) {
        try {
          if (resumeLogin(sessionStorage)) {
            location.replace("/onboarding");
            return;
          }
        } catch {
          // Storage may be disabled. Keep normal league access available.
        }
      }
      if (!user || user.is_anonymous) {
        setError("Sign in to open your league.");
        return;
      }
      if (genesis) restoreLeagueSection();
      let id = seasonId;
      let commissioner = false;
      let token = "";
      if (genesis || !id) {
        if (!session) return setError("Sign in again to open Genesis.");
        token = session.access_token;
        const response = await fetch("/api/genesis/home", {
          headers: { Authorization: "Bearer " + session.access_token },
          cache: "no-store",
        });
        const result = response.ok ? await response.json() : null;
        if (!active || run !== generation) return;
        if (response.status >= 500)
          throw Error("League temporarily unavailable");
        commissioner = !!result?.commissioner;
        id = result?.id;
        if (!id || (seasonId && id !== seasonId)) {
          setError("This room is unavailable for your account.");
          return;
        }
      }
      const dashboard = genesis && commissioner && remembered(user.id);
      if (dashboard && (!location.hash || location.hash === "#home")) {
        location.replace("/commissioner#" + dashboard);
        return;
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
      if (!active || run !== generation) return;
      if (season.error) throw season.error;
      if (!season.data?.season_data) {
        setError("This room is unavailable for your account.");
        return;
      }
      setError("");
      // Keep the retry signal through an immediate bounce back to login.
      if (genesis && attempts() && stableLogin === undefined)
        stableLogin = window.setTimeout(() => {
          if (active && run === generation) attempts("clear");
          stableLogin = undefined;
        }, 60000);
      const version = season.data.updated_at;
      observed = { id, version };
      const playerName = participant?.data?.player_name;
      const current = {
        id,
        version,
        room: season.data.season_data,
        owner: season.data.user_id === user.id,
        viewer: link.data?.discord_user_id,
        playerName,
        commissioner: commissioner && season.data.user_id === user.id,
        adminActive: !!dashboard,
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
      if (!active || run !== generation || weekly?.id !== id) return;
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
    // Poll only the row timestamp. Read the full league on change or once
    // a minute for schedule and kickoff changes outside the season row.
    const timer = genesis
      ? window.setInterval(async () => {
          if (document.hidden || loading || !active) return;
          if (!observed || Date.now() - last >= 59000) return refresh();
          const { data } = await supabase
            .from("seasons")
            .select("updated_at")
            .eq("id", observed.id)
            .maybeSingle();
          if (active && data && data.updated_at !== observed.version) refresh();
        }, 20000)
      : undefined;
    if (genesis) {
      window.addEventListener("genesis:refresh", forceRefresh);
      window.addEventListener("online", forceRefresh);
      window.addEventListener("focus", refresh);
      window.addEventListener("pageshow", refresh);
      document.addEventListener("visibilitychange", refresh);
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_IN" && session && session.user.id !== account) {
        generation++;
        account = session.user.id;
        observed = undefined;
        setState(null);
        setError("");
        window.clearTimeout(timerId);
        timerId = window.setTimeout(forceRefresh, 0);
      }
      if (event === "SIGNED_OUT") {
        generation++;
        account = undefined;
        observed = undefined;
        window.clearTimeout(timerId);
        setState(null);
        setError("Sign in to open your league.");
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
      window.clearTimeout(stableLogin);
      window.clearTimeout(timerId);
      window.clearInterval(timer);
      window.removeEventListener("genesis:refresh", forceRefresh);
      window.removeEventListener("online", forceRefresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [seasonId, genesis]);
  if (genesis && !state && !error) return <Splash />;
  if (state && !error)
    return (
      <Hub
        key={state.id}
        initialRoom={state.room}
        genesis={genesis}
        weekTools={state.commissioner}
        adminActive={state.adminActive}
        memberWeek={state.week}
        playerName={state.playerName}
        live={{
          seasonId: state.id,
          owner: !genesis && state.owner,
          viewer: state.viewer,
          guild: state.guild,
          saved: genesis
            ? (id, pick, synced) =>
                setState((s) => {
                  const ledger = s?.room.genesisPicks;
                  if (!s || !ledger || s.viewer !== pick.discordUserId)
                    return s;
                  const matchups = ledger.matchups.map((m) =>
                    m.id === id
                      ? {
                          ...m,
                          pickSyncPending: !synced,
                          picks: { ...m.picks, [pick.discordUserId]: pick },
                        }
                      : m,
                  );
                  return {
                    ...s,
                    room: { ...s.room, genesisPicks: { ...ledger, matchups } },
                  };
                })
            : undefined,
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
        {genesis && error && <p>{error}</p>}
        {genesis &&
          !seasonId &&
          error.startsWith("This room is unavailable") && (
            <form
              className="mx-auto mt-5 max-w-sm"
              onSubmit={(event) => {
                event.preventDefault();
                const field = event.currentTarget.elements.namedItem(
                  "invite",
                ) as HTMLInputElement;
                const token = pastedInvite(field.value);
                if (!token) {
                  field.setCustomValidity(
                    "Paste the complete private Genesis invite link.",
                  );
                  field.reportValidity();
                  return;
                }
                field.value = "";
                location.replace("/onboarding#invite=" + token);
              }}
            >
              <label htmlFor="invite">
                New coach? Paste your private invite link to finish joining.
              </label>
              <input
                id="invite"
                type="password"
                autoComplete="off"
                required
                className="my-3 block w-full rounded-lg border p-3"
                placeholder="Private invite link"
                onChange={(event) => event.currentTarget.setCustomValidity("")}
              />
              <button className="pl-go" type="submit">
                Continue onboarding
              </button>
            </form>
          )}
        {genesis && !seasonId && error.startsWith("This room is unavailable") && (
          <Link href="/account-help" className="mt-5 block text-amber-300 underline">Already have a team? Get a repair code</Link>
        )}
        {error.startsWith("Unable to reconnect") && (
          <button
            type="button"
            className="pl-go"
            onClick={() => location.reload()}
          >
            Retry connection
          </button>
        )}
        {error && !error.startsWith("Unable to reconnect") && (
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

