import { saveArchive, readArchive } from "../lib/rankArchive.ts";
// Preview only. Exercise the same read path as the commissioner without exposing
// member identities, raw API bodies, tokens, or links to the live room.
import { buildNews, headlines } from "../lib/newsroom.ts";
import { commissionerOverview } from "../lib/commissioner.ts";
import { isGenesisPreview } from "../lib/previewScope.ts";
import { buildBook } from "../lib/bookSnapshot.ts";
import { announcements } from "../lib/sportsbook.ts";
import { buildTeams } from "../lib/teamDashboard.ts";
import { historySource } from "../lib/historySource.ts";
import { connectDynasty, snapshotFrom } from "../lib/readDynasty.ts";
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
  const recruiting = await recruitingCheck(id, row.season_data).catch(() => {
    console.log("Genesis recruiting unavailable");
    return null;
  });
  const source = await connectDynasty(id, env.DYNASTY_API_KEY.trim());
  const snap = await snapshotFrom(source, true);
  try {
    const archive = await historySource(source, snap.schedule, snap.standings);
    const room = row.season_data;
    const old = room.genesisHistory?.games || [];
    const count = (a, key) =>
      Object.fromEntries(
        [...new Set(a.map(key))].map((k) => [
          k,
          a.filter((i) => key(i) === k).length,
        ]),
      );
    console.log(
      "Genesis history coverage " +
        JSON.stringify({
          seasons: archive.seasons.map((s) => [
            s.year,
            s.schedule.data.filter((g) => g.played && g.kind !== "cpu_vs_cpu")
              .length,
            !!s.standings,
          ]),
          periods: count(archive.periods, (p) => p.season),
          missing: archive.missing,
          titles:
            archive.honors &&
            count(
              archive.honors.filter((h) => h.opponent),
              (h) => h.season,
            ),
          awards: archive.honors?.filter((h) => h.kind === "award").length,
          room: count(old, (g) => Number(g.seasonYear) || 0),
          kind: count(old, (g) =>
            ["pvp", "cpu"].includes(g.gameType) ? g.gameType : "unknown",
          ),
          stage: old.filter((g) => g.stage).length,
          weeks: old.filter(
            (g) => g.seasonYear && /^(week|wk)\s*\d+/i.test(g.stage),
          ).length,
          one: old.filter((g) => g.seasonYear && !!g.playerA !== !!g.playerB)
            .length,
          namedTitles: archive.honors?.filter((h) => h.opponent && h.team.user)
            .length,
          coached: old.filter((g) => g.playerA && g.playerB).length,
          achievements: room.genesisHistory?.postseasonAchievements?.length,
          picks: count(
            room.genesisPicks?.matchups || [],
            (m) => Number(m.seasonYear) || 0,
          ),
        }),
    );
  } catch {
    console.log("Genesis history data unavailable");
  }
  try {
    const news = buildNews(row.season_data, snap, id);
    try {
      const scope = {
        room: row.season_data,
        league: id,
        id: env.GENESIS_ROOM_ID,
      };
      const state = await saveArchive(scope, snap, news);
      const data = await readArchive(scope);
      console.log(
        "Genesis ranking archive " + state + " weeks=" + data.weeks.length,
      );
    } catch (e) {
      console.log(
        "Genesis ranking archive unavailable",
        e.constructor.name,
        !!env.GENESIS_ARCHIVE_STORE_ID,
      );
    }
    const items = recruiting
      ? headlines(buildCenter(recruiting, row.season_data, id))
      : null;
    console.log(
      "Genesis newsroom verified " +
        JSON.stringify({
          teams: news.rankings.length,
          week: news.week,
          finals: news.games.length,
          pvp: news.games.filter((g) => g.pvp).length,
          ranked: news.games.filter((g) => g.away.poll || g.home.poll).length,
          upsets: news.upsets.length,
          featured: !!news.highlight,
          omissions: news.skipped + news.excluded,
          excluded: news.excluded,
          issues: news.issues,
          conflicts: news.mismatches,
          cpuGames: snap.schedule.data.filter(
            (g) => g.kind === "cpu_vs_cpu" && g.played,
          ).length,
          drafts: news.stories.length,
          recruiting:
            items &&
            items.recent.length + items.commits.length + items.battles.length,
          fresh: news.fresh,
        }),
    );
  } catch {
    console.log("Genesis newsroom unavailable");
  }
  try {
    const overview = commissionerOverview(
      row.season_data,
      id,
      snap,
      recruiting,
      { pauses: null, weekly: null, sportsbook: null, recruiting: null },
    );
    console.log(
      "Genesis commissioner verified " +
        JSON.stringify({
          weekly: !!overview.weekly.data,
          recruiting: !!overview.recruiting.data,
          sportsbook: !!overview.sportsbook.data,
          drafts: overview.drafts.length,
          size: Buffer.byteLength(JSON.stringify(overview)),
          canReview: overview.weekly.data?.canReview,
        }),
    );
  } catch {
    console.log("Genesis commissioner unavailable");
  }
  try {
    const dashboard = buildTeams(row.season_data, snap, id);
    const { teams } = dashboard;
    console.log(
      "Genesis teams verified " +
        JSON.stringify({
          count: teams.length,
          records: teams.filter((t) => t.record).length,
          readyKnown: teams.filter((t) => t.ready !== null).length,
          schedules: teams.filter((t) => t.games.length).length,
          minGames: Math.min(...teams.map((t) => t.games.length)),
          upcoming: teams.filter((t) => t.nextId !== null).length,
          missingScores: teams
            .flatMap((t) => t.games)
            .filter((g) => g.played && !g.score).length,
          skipped: teams.reduce((n, t) => n + t.skipped, 0),
          fresh: dashboard.fresh,
        }),
    );
  } catch (e) {
    console.log(
      "Genesis team check unavailable",
      e instanceof ReviewError ? e.message : "",
    );
  }
  try {
    const book = buildBook(row.season_data, snap, id);
    const games = book.events.filter((e) => e.week === book.week);
    console.log(
      "Genesis sportsbook verified " +
        JSON.stringify({
          season: book.season,
          week: book.week,
          teams: book.schools.length,
          pvp: games.length,
          priced: games.filter((e) => e.line).length,
          kickoffs: games.filter((e) => e.kickoff).length,
          finals: book.events.filter((e) => e.status === "final").length,
          review: book.events.filter((e) => e.status === "review").length,
          drafts: announcements(book).messages.length,
          fresh: book.fresh,
        }),
    );
  } catch {
    console.log("Genesis sportsbook unavailable");
  }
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
        holds: [...new Set(review.rows.map((r) => r.note).filter(Boolean))],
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

import { recruitingFeeds } from "../lib/readRecruiting.ts";
import { buildCenter } from "../lib/recruiting.ts";
async function recruitingCheck(id, room) {
  const snapshot = await recruitingFeeds(id, env.DYNASTY_API_KEY.trim());
  const view = buildCenter(snapshot, room, id);
  console.log(
    "Genesis recruiting verified " +
      JSON.stringify({
        rows: view.rows.length,
        ranks: view.ranks.length,
        genesis: view.ranks.filter((x) => x.genesis).length,
        commits: view.commitCount,
        battles: view.battles,
        news: view.news.length,
        fresh: view.fresh,
        bytes: Buffer.byteLength(JSON.stringify(view)),
        five: view.rows.filter((p) => p.stars === 5).length,
      }),
  );
  const key = { name: "genesis-preview-recruiting" };
  const job = await Schedules.get(key);
  if (
    job.source !== "static" ||
    job.target.type !== "path" ||
    job.target.path !== "/api/genesis/recruiting/scheduled" ||
    job.target.requestMethod !== "GET" ||
    job.expression.type !== "cron" ||
    job.expression.cron !== "12,42 * * * *"
  )
    return console.log("Genesis recruiting schedule mismatch");
  console.log("Genesis recruiting schedule " + job.state);
  return snapshot;
}
