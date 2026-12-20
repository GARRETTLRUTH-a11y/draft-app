import { DynastyClient } from "cfb27-dynasty";
const env = process.env;
if (
  env.VERCEL_ENV === "preview" &&
  env.VERCEL_GIT_COMMIT_REF === "preview/genesis-dynasty-sync"
) {
  const apiKey = env.DYNASTY_API_KEY?.trim();
  if (!apiKey) console.log("Genesis preview waiting for key");
  else
    try {
      const api = new DynastyClient({
        apiKey,
        timeoutMs: 8000,
        maxRetries: 0,
        fetch: (input, init) => fetch(input, { ...init, redirect: "error" }),
      });
      const league = await api.getLeague();
      const id = Number(env.GENESIS_LEAGUE_ID);
      if (league.league_id !== id || league.data.league_id !== id)
        console.log("Genesis preview league mismatch");
      else {
        const reads = await Promise.all([
          api.listMembers({ period: "current" }),
          api.listSchedule({ user_games: true }),
          api.listStandings({ period: "current" }),
        ]);
        console.log(
          reads.every(
            (r) => r.league_id === id && r.data_version === league.data_version,
          )
            ? "Genesis preview league and feeds verified"
            : "Genesis preview feeds need a fresh check",
        );
        // Check the room binding without emitting identifiers, coach names or raw provider responses.
        const { createClient } = await import("@supabase/supabase-js");
        const admin = createClient(
          env.NEXT_PUBLIC_SUPABASE_URL,
          env.SUPABASE_SERVICE_ROLE_KEY,
          { auth: { persistSession: false, autoRefreshToken: false } },
        );
        const { data: row } = await admin
          .from("seasons")
          .select("season_data")
          .eq("id", env.GENESIS_ROOM_ID)
          .maybeSingle();
        if (!row?.season_data) console.log("Genesis check room unavailable");
        else {
          const room = row.season_data;
          const [members, schedule, standings] = reads;
          const info = league.data;
          const safe = (s) =>
            String(s ?? "")
              .replace(/[^a-zA-Z0-9. -]/g, "")
              .slice(0, 30);
          const clean = (s) =>
            safe(s)
              .toLowerCase()
              .replace(/[^a-z0-9]/g, "");
          const players = room.players || [];
          const people = members.data.filter(
            (m) =>
              m.user_id >= 0 &&
              m.user_name.trim().toLowerCase() !== "pc-sync-01",
          );
          const labels = [
            ...new Set(schedule.data.map((g) => safe(g.displayed_week))),
          ];
          const stats = {
            roomYear: Number(room.seasonYear),
            index: Number(room.currentWeek),
            override: !!room.periodLabel,
            roster: players.length,
            year: info.current_period?.season,
            stage: safe(info.season_text),
            period: safe(info.current_period?.season_text),
            status: safe(info.last_sync_status),
            active: info.status === "active",
            ageMinutes: Math.round(
              (Date.now() - Date.parse(info.last_sync_at)) / 60000,
            ),
            members: people.length,
            matched: people.filter((m) =>
              players.some((p) => clean(p.team) === clean(m.team_name)),
            ).length,
            eaReady: people.filter((m) => m.ready_to_advance).length,
            autopilot: [
              ...new Set(people.map((m) => safe(m.auto_pilot))),
            ].slice(0, 3),
            scheduleYear: schedule.season,
            labels: labels.slice(0, 3),
            games: schedule.data.length,
            ratings: standings.data.filter((t) =>
              people.some((m) => m.team_key === t.team_key),
            ).length,
          };
          console.log("Genesis check " + JSON.stringify(stats));
        }
      }
    } catch {
      console.log("Genesis preview could not verify all feeds");
    }
}
