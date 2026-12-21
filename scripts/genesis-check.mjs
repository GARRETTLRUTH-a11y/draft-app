import { checkBackup } from "../lib/launchBackup.ts";
import { launchRoster, checkBot } from "../lib/launchRoster.ts";
import { registerTestCommands } from "../lib/testCommands.ts";
import { rehearse } from "../lib/weekRehearsal.ts";
import { discordAudit } from "../lib/coachAccess.ts";
import { gameButtons, weekButtons, payloads } from "../lib/discordCards.ts";
import { rosterLinks } from "../lib/coachAccess.ts";
import { readOperations, writeOperations } from "../lib/roomStore.ts";
import { roomConsole } from "../lib/roomConsole.ts";
import { loadBoard } from "../lib/roomDraft.ts";
import { careers } from "../lib/legacy.ts";
import { legacyFeed } from "../lib/legacyFeed.ts";
import { readHall, saveHall } from "../lib/hallStore.ts";
import { leagueHistory } from "../lib/leagueHistory.ts";
import { records, rivalries, conferences } from "../lib/records.ts";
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
import { ReviewError, teamKey, weekNumber } from "../lib/dynasty.ts";
import { createClient } from "@supabase/supabase-js";
import { Schedules, SchedulesApiError } from "@vercel/schedules";

const env = process.env;
async function check() {
  if (!isGenesisPreview()) return;
  const project = env.NEXT_PUBLIC_SUPABASE_URL?.match(
    /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/,
  )?.[1];
  if (project)
    console.log(
      "Genesis auth settings https://supabase.com/dashboard/project/" +
        project +
        "/auth/url-configuration",
    );
  const status = await registerTestCommands().catch((error) =>
    /^Discord HTTP [0-9]{3}$/.test(error.message)
      ? error.message
      : "registration unavailable",
  );
  console.log("Genesis Discord commands", status);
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
    .select("season_data,user_id")
    .eq("id", env.GENESIS_ROOM_ID)
    .maybeSingle();
  if (!row?.season_data) return console.log("Genesis preview room unavailable");
  const scopeForLaunch = {
    id: env.GENESIS_ROOM_ID,
    league: id,
    room: row.season_data,
  };
  try {
    const backup = await checkBackup(
      admin,
      { ...scopeForLaunch, owner: row.user_id },
      true,
    );
    console.log("Genesis backup " + JSON.stringify(backup));
  } catch {
    console.log("Genesis backup unavailable — hold release");
  }
  try {
    const room = row.season_data;
    const board = await loadBoard(admin, row.user_id, room);
    console.log(
      "Genesis draft verified " +
        JSON.stringify({
          source: board.source,
          linked: !!room.sourceDraftId,
          coaches: board.order.length,
          selected: board.selected.length,
          pool: board.pool.length,
          seasonStage: room.currentWeek,
          lines: room.genesisPicks?.matchups?.length,
          reminders: room.reminders?.length,
          roles: Object.keys(room.discordTeamRoleIds ?? {}).length,
        }),
    );
  } catch {
    console.log("Genesis draft needs review");
  }
  try {
    const bindings = await rosterLinks(
      admin,
      env.GENESIS_ROOM_ID,
      row.season_data,
    );
    console.log(
      "Genesis coach matches " +
        JSON.stringify({
          participants: bindings.length,
          discord: bindings.filter((b) => b.discord).length,
          roster: row.season_data.players.length,
        }),
    );
    const [state, bot] = await Promise.all([
      readOperations(scopeForLaunch),
      checkBot(),
    ]);
    const { rows } = launchRoster(
      row.season_data,
      state.data,
      bindings,
      bot,
      state.etag,
    );
    console.log(
      "Genesis launch " +
        JSON.stringify({
          botRoute: bot?.endpoint ?? null,
          originalRoles: rows.filter((r) => r.mapping === "Original room")
            .length,
          previewOnly: rows
            .filter((r) => r.mapping === "Preview only")
            .map((r) => r.team),
          botLinks: rows.filter((r) => r.source === "Bot link").length,
          signInOnly: rows
            .filter((r) => r.source === "Discord sign-in")
            .map((r) => r.team),
          eligible: rows.filter((r) => r.eligible).length,
          checked: rows
            .filter(
              (r) =>
                ["LSU", "SMU"].includes(r.team) ||
                !r.linked ||
                r.mapping !== "Original room",
            )
            .map(({ team, source, mapping, access, history }) => ({
              team,
              source,
              mapping,
              access,
              history,
            })),
        }),
    );
  } catch {
    console.log("Genesis coach matches unavailable");
  }
  try {
    const settings = await fetch(
      new URL("/auth/v1/settings", env.NEXT_PUBLIC_SUPABASE_URL),
      {
        headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
        redirect: "error",
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!settings.ok) throw Error();
    const { external } = await settings.json();
    console.log(
      "Genesis sign-in providers " +
        JSON.stringify({
          discord: !!external?.discord,
          email: !!external?.email,
        }),
    );
  } catch {
    console.log("Genesis sign-in settings unavailable");
  }
  const recruiting = await recruitingCheck(id, row.season_data).catch(() => {
    console.log("Genesis recruiting unavailable");
    return null;
  });
  const source = await connectDynasty(id, env.DYNASTY_API_KEY.trim());
  const snap = await snapshotFrom(source, true);
  // Compare schedule dates and team opponents independently from the source
  // period. Never log account IDs, user names or the full member response.
  const year = snap.schedule.season;
  const label = weekNumber(snap.league.data.season_text, year);
  const schools = snap.members.data.filter(
    (m) => m.user_id >= 0 && m.user_name.toLowerCase() !== "pc-sync-01",
  );
  const leagueSchools = new Set(schools.map((m) => m.team_key));
  const games = snap.schedule.data.filter((g) => g.season === year);
  const known = Array.from(
    new Set(games.flatMap((g) => [g.home.team, g.away.team])),
  ).sort((a, b) => b.length - a.length);
  const opponent = (m) =>
    known.find((t) => teamKey(m.opponent).includes(teamKey(t))) ?? null;
  const baylor = schools.find((m) => teamKey(m.team_name) === "baylor");
  console.log(
    "Genesis week audit " +
      JSON.stringify({
        label,
        version: snap.league.data_version,
        membersWithOpponent: schools.filter((m) => m.opponent).length,
        recognized: schools.filter(opponent).length,
        baylorOpponent: baylor && opponent(baylor),
        lastSync: snap.league.data.last_sync_at,
        periods: (await source.api.listPeriods().catch(() => null))?.data
          .filter((p) => p.season === year)
          .slice(0, 6)
          .map((p) => weekNumber(p.season_text, year)),
      }),
  );
  for (const w of [0, 1, 2, 3, 4, 5]) {
    const slate = games.filter((g) => weekNumber(g.displayed_week, year) === w);
    const user = slate.filter(
      (g) =>
        leagueSchools.has(g.home.team_key) ||
        leagueSchools.has(g.away.team_key),
    );
    const both = (g) =>
      leagueSchools.has(g.home.team_key) && leagueSchools.has(g.away.team_key);
    const matches = schools.filter((m) =>
      user.some(
        (g) =>
          (g.home.team_key === m.team_key && g.away.team === opponent(m)) ||
          (g.away.team_key === m.team_key && g.home.team === opponent(m)),
      ),
    );
    console.log(
      "Genesis week audit " +
        JSON.stringify({
          display: w,
          index: [...new Set(slate.map((g) => g.week))],
          all: slate.length,
          final: slate.filter((g) => g.played).length,
          user: user.length,
          finished: user.filter((g) => g.played).length,
          opponentsMatched: matches.length,
          games: user
            .filter(
              (g) =>
                both(g) ||
                [g.away.team, g.home.team].some((t) => teamKey(t) === "baylor"),
            )
            .map(
              (g) =>
                g.away.team + " @ " + g.home.team + (g.played ? " FINAL" : ""),
            ),
        }),
    );
  }
  try {
    const scope = {
      room: row.season_data,
      id: env.GENESIS_ROOM_ID,
      league: id,
    };
    const state = await readOperations(scope);
    // Provision the empty preview register once. No test actions are persisted.
    if (!state.etag) await writeOperations(scope, state.data, null);
    const board = await loadBoard(admin, row.user_id, scope.room);
    const run = (patch) => roomConsole(scope.room, patch, board, snap, id);
    const current = run(state.data);
    const d = current.data;
    try {
      const audit = await discordAudit(admin, scope.id, scope.room, state.data);
      console.log(
        "Genesis Discord roster " +
          JSON.stringify({
            unlinkedSchools: audit.filter((c) => !c.linked).map((c) => c.team),
            missingRoles: d.unmapped,
            approved: audit.filter((c) => c.approved).length,
          }),
      );
      const { steps, ...report } = rehearse(scope.room, board, snap, id);
      console.log(
        "Genesis Discord rehearsal " +
          JSON.stringify({ ...report, cards: steps.length }),
      );
    } catch {
      console.log("Genesis Discord rehearsal unavailable");
    }
    // Simulate all three markets on a disposable copy. Never place a
    // test ticket in a saved account, open a real line, or send a message.
    try {
      const sim = d.proposed.length
        ? run(current.apply({ action: "openAll" }))
        : current;
      const line = sim.data.lines.find(
        (g) => g.status === "open" && g.marketLine,
      );
      let holds = null;
      if (line) {
        const testUser = "test-preflight";
        const coach = d.coaches.find((c) => c.team === line.away);
        const tomorrow = new Date(Date.now() + 86400000)
          .toISOString()
          .slice(0, 10);
        let trial = line.kickoff
          ? sim
          : run(
              sim.apply({
                action: "discord",
                control: gameButtons(d.season, d.stage, line)[0][0].custom_id,
                player: coach.id,
                value: tomorrow + "T18:00",
                zone: "ET",
              }),
            );
        const timed = trial.data.lines.find((m) => m.key === line.key);
        const buttons = gameButtons(d.season, d.stage, timed);
        for (const row of buttons.slice(1)) {
          trial = run(
            trial.apply(
              {
                action: "discord",
                control: row[0].custom_id,
                player: coach.id,
                stake: 10,
              },
              testUser,
            ),
          );
        }
        const messages = trial.data.messages.filter(
          (m) => m.thread === line.away + " at " + line.home,
        );
        console.log(
          "Genesis Discord dry run " +
            JSON.stringify({
              markets: buttons.length - 1,
              threadCards: messages.length,
              silent:
                messages.length > 0 &&
                messages.every((m) =>
                  payloads(m).every(
                    (part) => !part.allowed_mentions.parse.length,
                  ),
                ),
              testEndpointConfigured: !!(
                env.GENESIS_TEST_DISCORD_PUBLIC_KEY &&
                env.GENESIS_TEST_DISCORD_GUILD_ID
              ),
            }),
        );
        const book = trial.ownBook(testUser);
        holds =
          book.pending === 30 &&
          book.available === 470 &&
          book.history.length === 3;
      }
      console.log(
        "Genesis unified markets " +
          JSON.stringify({
            priced: sim.data.lines.filter((g) => !!g.marketLine).length,
            sharedHold: holds,
            confirmed: d.lines.filter(
              (g) => g.status === "open" && g.marketLine,
            ).length,
            withKickoff: d.lines.filter(
              (g) => g.status === "open" && g.marketLine && g.kickoff,
            ).length,
          }),
      );
    } catch {
      console.log("Genesis unified markets need review");
    }
    const pending = d.coaches.find((c) => !c.rta && !c.issue && !c.ea);
    const checked = pending
      ? run(
          current.apply({
            action: "discord",
            control: weekButtons(d.season, d.stage)[0][0].custom_id,
            player: pending.id,
          }),
        )
      : current;
    const test = checked.data.next
      ? run(checked.apply({ action: "advance", confirm: true }))
      : null;
    console.log(
      "Genesis integration verified " +
        JSON.stringify({
          stage: d.label,
          source: d.original.source,
          coaches: d.coaches.length,
          ready: d.ready,
          ea: d.coaches.filter((c) => c.ea).length,
          rta: d.coaches.filter((c) => c.rta).length,
          both: d.coaches.filter((c) => c.ea && c.rta).length,
          holds: d.holds,
          offers: d.proposed.length,
          lines: d.lines.length,
          ledger: d.ledger.length,
          roles: d.roleCount,
          bot: !!d.bot.summary,
          bytes: JSON.stringify(d).length,
          version: state.data.version,
          storage: true,
          combinedTest: pending ? checked.data.ready === d.ready + 1 : null,
          rolloverTest: test
            ? test.data.ready === 0 && test.data.stage === d.stage + 1
            : null,
        }),
    );
  } catch (e) {
    console.log("Genesis integration unavailable", e.constructor.name);
  }
  try {
    const archive = await historySource(source, snap.schedule, snap.standings);
    const room = row.season_data;

    const count = (a, key) =>
      Object.fromEntries(
        [...new Set(a.map(key))].map((k) => [
          k,
          a.filter((i) => key(i) === k).length,
        ]),
      );
    const history = leagueHistory(room, snap, archive, id);
    try {
      const scope = { id: env.GENESIS_ROOM_ID, league: id };
      const state = await readHall(scope);
      // Initialize only an empty, missing register. Never alter commissioner decisions in a build.
      const saved = state.etag
        ? state.data
        : await saveHall(scope, state.data, null);
      const feed = legacyFeed(room, history, archive, snap.members.data, saved);
      const ranked = careers(feed);
      console.log(
        "Genesis legacy verified " +
          JSON.stringify({
            profiles: ranked.length,
            active: ranked.filter((c) => c.current).length,
            registered: !!saved,
            year: feed.season,
            matchups: rivalries(feed.games, "Coaches").length,
            trophies: feed.trophies.length,
            assigned: feed.trophies.filter((t) => t.coach).length,
            basis: count(feed.trophies, (t) => t.basis),
            cabinets: ranked.filter((c) => c.honors.length).length,
            credits: ranked.reduce((s, c) => s + c.honors.length, 0),
            withSeasons: ranked.filter((c) => c.seasons.length > 1).length,
            hall: saved.hall.length,
            bytes: JSON.stringify(feed).length,
          }),
      );
    } catch (e) {
      console.log("Genesis legacy unavailable", e.constructor.name);
    }
    const games = history.games;
    console.log(
      "Genesis history verified " +
        JSON.stringify({
          years: count(games, (g) => g.year),
          pvp: games.filter((g) => g.pvp).length,
          current: games.filter((g) => g.year === history.season).length,
          coaches: records(games, "Coaches").length,
          schools: records(games, "Schools").length,
          series: rivalries(games, "Coaches").length,
          conferences: conferences(games).rows.length,
          titles: history.titles.length,
          national: history.titles.filter((t) => t.national).length,
          awards: history.awards.length,
          skipped: history.skipped,
          bytes: JSON.stringify(history).length,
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
      const entries = data.weeks.filter((w) => w.season === news.season);
      const verified =
        entries.length === news.week + 1 &&
        entries.every(
          (w, index) =>
            w.week === index && w.rows.length === news.rankings.length,
        ) &&
        entries
          .at(-1)
          ?.rows.every(
            (r, i) =>
              r.name === news.rankings[i].name &&
              r.score === news.rankings[i].score,
          );
      console.log(
        "Genesis ranking archive " +
          state +
          " weeks=" +
          entries.length +
          " verified=" +
          verified +
          " rebuilt=" +
          entries.filter((w) => w.rebuilt).length,
      );
    } catch (e) {
      console.log(
        "Genesis ranking archive unavailable",
        e.constructor.name,
        e.message?.match(/(?:fetch blob: |status )(\d{3})/)?.[1],
        !!env.VERCEL_OIDC_TOKEN,
        env.GENESIS_ARCHIVE_STORE_ID === env.GENESIS_HISTORY_STORE_ID,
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
if (env.VERCEL_ENV === "production" && env.GENESIS_RELEASE_MODE) {
  const { verifyMembers } = await import("./genesis-members.mjs");
  try {
    await verifyMembers(env);
  } catch {
    console.error(
      "Genesis member release blocked. Check release settings, original roster, Discord routing, draft and week alignment.",
    );
    process.exitCode = 1;
  }
} else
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
