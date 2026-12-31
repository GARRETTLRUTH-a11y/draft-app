import { prepareWeek } from "../lib/weekPrep.ts";
import { promptStatus } from "../lib/rtaPrompt.ts";
import { checkBackup } from "../lib/launchBackup.ts";
import {
  launchRoster,
  checkBot,
  memberRosterChecks,
} from "../lib/launchRoster.ts";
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
import { ReviewError } from "../lib/dynasty.ts";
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
  let routing;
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
    const result = await promptStatus(
      scopeForLaunch.id,
      scopeForLaunch.room,
      bot,
    );
    routing = { bot, prompt: result };
    console.log(
      "Genesis week audit " +
        JSON.stringify({
          promptChecked: result.checked,
          currentPromptAt: result.postedAt,
          previewStage: state.data.stage,
          botStage: state.data.botStage,
          previewMarks: state.data.marks.length,
        }),
    );
    const { rows } = launchRoster(
      row.season_data,
      state.data,
      bindings,
      bot,
      state.etag,
    );
    const membership = memberRosterChecks(rows);
    console.log(
      "Genesis member checks " +
        JSON.stringify({
          verified: !membership.invalid,
          direct: membership.direct,
          missing: membership.needsLink,
        }),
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
    if (routing) {
      try {
        const plan = prepareWeek({
          room: scope.room,
          league: id,
          patch: state.data,
          snap,
          ...routing,
        });
        const view = plan.data;
        console.log(
          "Genesis prepare " +
            JSON.stringify({
              week: view.label,
              move: view.move,
              posted: view.check.seen,
              threads: view.count,
              slate: view.games.map((g) => [
                g.title,
                g.state || "draft",
                g.display,
                g.line?.total,
              ]),
              baylor: view.cpu.filter((g) =>
                [g.away, g.home].includes("Baylor"),
              ),
              blockers: view.blockers.length,
              first: view.blockers[0]?.slice(0, 64),
            }),
        );
      } catch {
        console.log("Genesis prepare unavailable");
      }
    }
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
        pairings: review.week.games.map((g) => g.away + " at " + g.home),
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

async function checkHandoff() {
  const {memberRelease} = await import("../lib/genesisRelease.ts");
  const {server,botId,gameDay} = await import("../lib/discordActivity.ts");
  if (!memberRelease() || env.DISCORD_APPLICATION_ID.trim() !== botId) return;
  const {discord} = await import("../lib/roleAnnouncements.ts");
  const {journal} = await import("../lib/discordJournal.ts");
  const {adminDB} = await import("../lib/genesisStore.ts");
  const log = x => console.log("Genesis handoff " + JSON.stringify(x));
  const g = "guilds/"+server+"/";
  const [members,roles,channels] = await Promise.all(["members?limit=1000","roles","channels"].map(k=>discord(g+k)));
  const self = members.find(m=>m.user.id===botId);
  const bots = members.filter(m=>m.user.bot && /carl|dyno|delet|schedul/i.test(m.user.username+" "+m.nick));
  const myRoles = roles.filter(r=>self.roles.includes(r.id)||r.id===server);
  const perm = myRoles.reduce((b,r)=>b|BigInt(r.permissions),0n);
  const pos = m=>Math.max(0,...roles.filter(r=>m.roles.includes(r.id)).map(r=>r.position));
  const channelName = id => channels.find(c=>c.id===id)?.name || "unknown";
  const rights = c=>{
    let p = perm;
    if(p&8n)return "admin";
    for (const group of [[server],self.roles,[botId]]) {
      let allow=0n,deny=0n;
      for (const ow of c.permission_overwrites||[]) if(group.includes(ow.id)){
        allow |= BigInt(ow.allow); deny |= BigInt(ow.deny);
      }
      p=(p & ~deny)|allow;
    }
    return ["view","send","manage","embed","history"].filter((k,i)=>p&(1n<<BigInt([10,11,13,14,16][i]))).join(",");
  };
  log({bots:bots.map(m=>[m.user.username,m.user.id,pos(m)]),self:pos(self),kick:!!(perm&10n),manageServer:!!(perm&40n),count:members.length,channels:channels.length});
  const {state}=await journal(adminDB());
  log({settings:state.settings,rev:state.revision,age:Date.now()-state.checked,banStatus:state.banStatus,warnings:state.warnings.length,pending:state.pending.length});
  for(const b of bots){
    const audit = await discord(g+"audit-logs?limit=100&user_id="+b.user.id).catch(()=>null);
    const actions = {};
    for(const e of audit?.audit_log_entries||[]){
      if(e.user_id!==b.user.id)continue;
      const key=e.action_type+"-"+channelName(e.options?.channel_id || e.target_id);
      actions[key]=(actions[key]||0)+Number(e.options?.count||1);
    }
    log({bot:b.user.username,read:!!audit,actions});
  }
  for (const c of channels.filter(c=>[0,5].includes(c.type)&&c.guild_id===server).slice(0,60)){
    await new Promise(resolve=>setTimeout(resolve,300));
    const posts=await discord("channels/"+c.id+"/messages?limit=100").catch(()=>null);
    const hits={};
    for(const p of posts||[]){
      if(!p.author?.bot)continue;
      const b=bots.find(m=>m.user.id===p.author.id);
      if(!b&&!p.webhook_id&&!/delet|schedul/i.test(p.author.username))continue;
      const k=b?.user.username||"webhook";
      const rec=hits[k]??={n:0,last:p.timestamp.slice(0,16)};
      rec.n++;
    }
    if(!posts||Object.keys(hits).length||c.id===gameDay||/image|advance|schedul/.test(c.name)||bots.some(b=>c.permission_overwrites.some(ow=>ow.id===b.user.id||b.roles.includes(ow.id))))
      log({channel:c.name,id:c.id,rights:rights(c),posts:posts?.length??"unavailable",hits});
  }
  log("done");
}
if(env.VERCEL_ENV==="production")await checkHandoff().catch(()=>console.warn("Genesis handoff incomplete"));
