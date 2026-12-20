// Preview only. Exercise the same read path as the commissioner without exposing
// member identities, raw API bodies, tokens, or links to the live room.
import { isGenesisPreview } from "../lib/previewScope.ts";
import { readSnapshot } from "../lib/readDynasty.ts";
import { buildWeeklyPreview } from "../lib/weeklyPreview.ts";
import { ReviewError } from "../lib/dynasty.ts";
import { createClient } from "@supabase/supabase-js";
import { Schedules, SchedulesApiError } from "@vercel/schedules";

const env = process.env;
async function check() {
  if (!isGenesisPreview()) return;
  if (!env.DYNASTY_API_KEY?.trim())
    return console.log("Genesis preview waiting for key");
  const id = Number(env.GENESIS_LEAGUE_ID);
  const admin = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const { data: row } = await admin
    .from("seasons")
    .select("season_data")
    .eq("id", env.GENESIS_ROOM_ID)
    .maybeSingle();
  if (!row?.season_data) return console.log("Genesis preview room unavailable");
  const snap = await readSnapshot(id, env.DYNASTY_API_KEY.trim());
  const { review, summary, details } = buildWeeklyPreview(
    row.season_data,
    snap,
    id,
  );
  console.log(
    "Genesis weekly verified " +
      JSON.stringify({
        year: review.week.year,
        week: review.week.stage - 1,
        lead: details.ahead,
        matched: details.matched,
        eaReady: details.eaReady,
        ready: summary.ready + summary.additions,
        manual: summary.holds,
        waiting: summary.waiting,
        ratings: details.ratings,
        changed: details.changed,
        pvp: review.week.games.length,
        cpu: details.games.length - review.week.games.length,
        remaining: details.remaining,
        finals: summary.finals,
        previous: details.recap.length,
        unresolved: details.unresolved,
        issues: details.issues.map((i) => i.reason).slice(0, 4),
        missing: details.coaches.filter((r) => r.game === "No confirmed game")
          .length,
        verified: details.verified,
        ageMinutes: Math.round(
          (Date.now() - Date.parse(review.week.syncedAt)) / 60000,
        ),
      }),
  );
  if (!env.VERCEL_OIDC_TOKEN || !env.CRON_SECRET)
    return console.log("Genesis schedule credentials unavailable");
  try {
    const key = { name: "genesis-preview-week" };
    const job = await Schedules.get(key);
    if (
      job.source !== "static" ||
      job.target.type !== "path" ||
      job.target.path !== "/api/genesis/preview/scheduled" ||
      job.target.requestMethod !== "GET" ||
      job.expression.type !== "cron" ||
      job.expression.cron !== "*/30 * * * *"
    )
      return console.log("Genesis schedule configuration mismatch");
    console.log("Genesis schedule verified " + job.state);
    // One-time commissioning of this preview branch only. The deployed receiver is read-only.
    if (
      job.state === "inactive" &&
      env.VERCEL_PROJECT_ID === "prj_IIqHeaXqHyFinzlIIYOIsFeDRHmK" &&
      job.projectId === env.VERCEL_PROJECT_ID &&
      job.ownerId === "team_EAreg0e9GgTX9vq4vrATmwW5" &&
      details.matched === review.rows.length
    ) {
      const enabled = await Schedules.enable(key);
      console.log("Genesis schedule enabled " + enabled.state);
      if (enabled.state === "active") {
        await Schedules.invoke(key);
        console.log("Genesis schedule test accepted");
      }
    }
  } catch (error) {
    console.log(
      "Genesis schedule lookup failed",
      error instanceof SchedulesApiError ? error.status : "unavailable",
    );
  }
}
check().catch((e) =>
  console.log(
    e instanceof ReviewError
      ? "Genesis weekly data requires review"
      : "Genesis preview check unavailable",
  ),
);
