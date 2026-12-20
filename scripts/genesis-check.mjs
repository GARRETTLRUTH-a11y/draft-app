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
      }
    } catch {
      console.log("Genesis preview could not verify all feeds");
    }
}
