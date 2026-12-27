import { advancePlan, realMessage, type AdvancePlan } from "./advancePlan";
import { magazine, type Issue } from "./magazine";
import { ungraded } from "./preAdvance";
import { modelReport, reportSummary } from "./modelReport";
import { preview as gamePreview, recordedSeries } from "./gameDay";
import type { LeagueStats } from "./leagueStats";
import { buildTeams } from "./teamDashboard";
import type { WeeklyAwards } from "./weeklyAwards";
import { sportsCenterCard, type RecapCard } from "./sportsCenterCard";
import { buildNews } from "./newsroom";
import type { Center } from "./recruiting";
import { leagueOrigin } from "@/lib/leagueShare";
import { createHash } from "node:crypto";
import { buildWeeklyPreview } from "./weeklyPreview";
import { buildBook } from "./bookSnapshot";
import { boardMessage } from "./rtaBoard";
import { GENESIS_ROLE_ID } from "./discordPvpThreads";
import { applyReview, ReviewError, teamKey } from "./dynasty";
import {
  buildGenesisLine,
  genesisStarterMessage,
  withGenesisAwayLine,
} from "./genesisLines";
import { signedAwayLine } from "./genesisPicks";
import { overlay, sameMatch, startWeek, type Patch } from "./roomPreview";
import {
  formatAdvanceWindow,
  formatWeekLabel,
  pendingExtensionRequests,
  periodHeading,
  type AdvanceWindow,
  type SeasonData,
} from "./season";
import { prices } from "./sportsbook";
import type { readSnapshot } from "./readDynasty";
import type { checkBot } from "./launchRoster";
import type { promptStatus } from "./rtaPrompt";

export type WeeklyRoom = SeasonData & {
  weekDeliveries?: Record<string, "reserved" | "posted">;
};
export type Options = AdvancePlan & {
  prompt?: boolean;
  recap?: boolean;
  coverage?: boolean;
  lines?: {
    key: string;
    include: boolean;
    neutral: boolean;
    spread?: number;
  }[];
};
export type Purpose = "week" | "lines";
type Input = {
  icons?:Record<string,string>;
  stability?:import("./stability").Stability;
  film?:string;
  weeklyChannel?: string | null;
  purpose?: Purpose;
  room: WeeklyRoom;
  patch?: Patch;
  snap: Awaited<ReturnType<typeof readSnapshot>>;
  league: number;
  bot: Awaited<ReturnType<typeof checkBot>>;
  prompt: Awaited<ReturnType<typeof promptStatus>> | null;
  recruiting?: Center | null;
  stats?: LeagueStats | null;
  awards?: WeeklyAwards | null;
  options?: Options;
  now?: number;
};
export const fingerprint = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");

export function forStage(
  room: WeeklyRoom,
  stage: number,
  window: AdvanceWindow | null = null,
): WeeklyRoom {
  if (room.currentWeek === stage) return room;
  if (room.currentWeek + 1 !== stage)
    throw new ReviewError("Only a single confirmed week can be opened.");
  return {
    ...room,
    currentWeek: stage,
    periodLabel: null,
    advanceWindow: window,
    readyPlayerIdsByWeek: { ...room.readyPlayerIdsByWeek, [stage]: [] },
    readySourcesByWeek: { ...room.readySourcesByWeek, [stage]: {} },
    extensionRequests: [],
    dynastyWeek: undefined,
  };
}

function choices(input: Options) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    (input.coverage !== undefined && typeof input.coverage !== "boolean") ||
    [input.startAt, input.endAt].some(
      (t) => t !== undefined && (typeof t !== "string" || t.length > 32),
    ) ||
    (input.recap !== undefined && typeof input.recap !== "boolean") ||
    (input.prompt !== undefined && typeof input.prompt !== "boolean") ||
    (input.deadline !== undefined &&
      (typeof input.deadline !== "string" ||
        input.deadline.length > 100 ||
        /[@<>\r\n]/.test(input.deadline))) ||
    (input.lines !== undefined &&
      (!Array.isArray(input.lines) ||
        input.lines.length > 64 ||
        input.lines.some(
          (l) =>
            !l ||
            typeof l.key !== "string" ||
            typeof l.include !== "boolean" ||
            typeof l.neutral !== "boolean" ||
            (l.spread !== undefined &&
              (typeof l.spread !== "number" ||
                Math.abs(l.spread) > 100 ||
                !Number.isInteger(l.spread * 2))),
        )))
  )
    throw new ReviewError(
      "Check the deadline and use half-point spreads within ±100.",
    );
  return new Map(input.lines?.map((l) => [l.key, l]));
}

// Read-only. Build the review and the private dispatch from the same verified slate.
// A new request always regenerates both, including on approval.
export function prepareWeek({
  weeklyChannel,
  icons={},
  stability,
  film,
  purpose = "week",
  room,
  patch,
  snap,
  league,
  bot,
  prompt,
  recruiting,
  awards,
  stats,
  options = {},
  now = Date.now(),
}: Input) {
  const edits = choices(options);
  const { review, details: d } = buildWeeklyPreview(room, snap, league, now);
  const { stage, year, label, syncedAt } = review.week;
  const linesOnly = purpose === "lines";
  if (
    linesOnly &&
    (options.prompt ||
      options.deadline ||
      options.startAt ||
      options.endAt ||
      options.coverage)
  )
    throw new ReviewError(
      "PvP lines cannot include a check-in or change the advance window.",
    );
  if (linesOnly && stage !== room.currentWeek)
    throw new ReviewError(
      "RTA shows " +
        d.roomLabel +
        " and Dynasty shows " +
        label +
        ". Use Post Advance Check to align them before posting lines.",
    );
  const blockers: string[] = [];
  if (d.ahead > 1)
    blockers.push("The game is more than one week ahead. Reconcile RTA first.");
  if (
    patch &&
    (patch.season !== year ||
      patch.stage > stage ||
      (patch.botStage ?? 0) > stage ||
      patch.showStaged)
  )
    blockers.push(
      "Return the preview to the original season and current game week first.",
    );
  if (now - Date.parse(syncedAt) > 3600000)
    blockers.push("Refresh Dynasty. Last sync was over an hour ago.");
  if (!d.verified)
    blockers.push(
      "Check the roster and schedule before opening the week.",
      ...d.issues.map((i) => i.game + " · " + i.reason),
    );
  if (d.ahead && pendingExtensionRequests(room).length)
    blockers.push("Resolve pending extensions in RTA before rolling over.");
  const schools = d.games.flatMap((g) => [teamKey(g.away), teamKey(g.home)]);
  if (new Set(schools).size !== schools.length)
    blockers.push("A team appears twice in this week’s schedule.");
  const missing = d.coaches
    .filter((c) => c.game === "No confirmed game")
    .map((c) => c.team);
  if (missing.length)
    blockers.push(
      "Confirm missing games or byes for " + missing.join(", ") + ".",
    );
  const heading = periodHeading(d.ahead ? null : room.periodLabel, stage, year);
  const key = year + "/" + stage + "/";
  const checkKey = key + "checkin";
  const checked = !linesOnly && prompt?.checked && prompt.label === heading;
  const postedAt = checked ? prompt.postedAt : null;
  const seen = !!postedAt || room.weekDeliveries?.[checkKey] === "posted";
  const drafted =
    !!patch &&
    (patch.preparedPromptStage === stage ||
      patch.messages.some(
        (m) =>
          [
            "Week opening",
            "Week check-in",
            "Week advance",
            "announcement",
            "nudge",
          ].includes(m.name) &&
          m.controls?.some((row) =>
            row.some(
              (b) => b.custom_id === "gd:" + year + ":" + stage + ":ready",
            ),
          ),
      ));
  const canPrompt =
    !!checked && !seen && !drafted && !room.weekDeliveries?.[checkKey];
  const sendPrompt = canPrompt && (options.prompt ?? !!d.ahead);
  const needsPlan =
    !!d.ahead ||
    (sendPrompt && !realMessage(formatAdvanceWindow(room.advanceWindow)));
  const deadline = needsPlan ? options.deadline?.trim() || "" : "";
  const startAt = needsPlan ? options.startAt : undefined;
  const endAt = needsPlan ? options.endAt : undefined;
  const schedule = advancePlan({ deadline, startAt, endAt }, now);
  if (needsPlan && schedule.error) blockers.push(schedule.error);
  const window = needsPlan ? schedule.window : null;
  const target =
    d.ahead > 1
      ? room
      : !d.ahead && window
        ? { ...room, advanceWindow: window }
        : forStage(room, stage, window);
  const preview = patch ? startWeek(patch, stage) : undefined;
  const effective = preview ? overlay(room, preview) : target;
  const rated = applyReview(effective, review, {
    ready: [],
    ratings: true,
    schedule: false,
  });
  const book = buildBook(effective, snap, league, now);
  const message = boardMessage(
    effective,
    review.rows.filter((r) => r.eaReady && !r.autoPilot).map((r) => r.id),
    needsPlan && !window
      ? "Choose an advance time or message above"
      : undefined,
  );
  let recap: RecapCard | null = null;
  const nextWeek = d.ahead === 1 && stage > 1;
  const coverage = !patch && sendPrompt && options.coverage !== false;
  let posts: string[] = []; let art:Issue["art"]={};
  const tags = coverage ? bot?.weeklyRoles?.(target) : undefined;
  if (coverage) {
    try {
      const news = buildNews(target, snap, league, now);
      if (nextWeek && news.week === stage - 1)
        recap = sportsCenterCard(news, awards, recruiting);
      const includeCard = !!recap && options.recap !== false;
      const issue=magazine(news,target,recruiting,awards,includeCard?recap:null,tags?.mention??(s=>s),icons,film,stability);
      posts=issue.posts;art=issue.art;
    } catch {
      // Keep the check-in available if the optional report is unavailable.
    }
    if (!posts.length)
      blockers.push(
        "Weekly report unavailable. Retry or deselect #weekly-preview.",
      );
    if (weeklyChannel === null)
      blockers.push(
        "Check the #weekly-preview channel or deselect the report.",
      );
  }
  if (linesOnly && !bot?.endpoint)
    blockers.push(
      "Couldn’t verify the Genesis bot and matchup channel. Try again.",
    );
  if (!linesOnly && (!bot?.endpoint || !checked))
    blockers.push(
      "Couldn’t verify the Genesis bot and check-in channel. Prepare again.",
    );
  const pending = Object.entries(room.weekDeliveries ?? {}).some(
    ([k, v]) => k.startsWith(key) && v === "reserved",
  );
  if (pending)
    blockers.push(
      "A previous delivery is unconfirmed. Reconcile it in Discord before retrying.",
    );
  const roster = buildTeams(effective, snap, league, now);
  const jobs = [];
  const games = [];
  for (const game of d.games.filter((g) => g.kind === "PvP")) {
    const { away, home, final } = game;
    const title = away + " at " + home;
    const id = key + [teamKey(away), teamKey(home)].sort().join("|");
    const match = (
      m: NonNullable<SeasonData["genesisPicks"]>["matchups"][number],
    ) => sameMatch(m, year, stage, away, home);
    const live = room.genesisPicks?.matchups.find(match);
    const existing = live ?? patch?.games.find(match);
    const event = book.events.find(
      (e) =>
        e.week === stage - 1 && e.away.name === away && e.home.name === home,
    );
    const state = final
      ? "Final · " + final
      : existing
        ? (live ? "On file" : "In preview") + " · " + existing.status
        : room.weekDeliveries?.[id]
          ? "Delivery recorded"
          : event?.status !== "scheduled" || !event.line
            ? "Check ratings or schedule"
            : "";
    const base = { key: id, title, away, home };
    if (state || !event) {
      games.push({
        ...base,
        state,
        display: existing?.displayLine ?? "",
        line: event?.line ?? null,
        draft: null,
      });
      if (!existing && !final && !room.weekDeliveries?.[id])
        blockers.push(title + " · Check ratings or schedule.");
      continue;
    }
    const edit = edits.get(id);
    const neutral = edit?.neutral ?? false;
    const model = {
      ...buildGenesisLine(rated, away, home, neutral, snap, stage - 1),
      stage: label,
      seasonYear: year,
    };
    const spread = edit?.spread ?? signedAwayLine(model);
    const line =
      spread === signedAwayLine(model)
        ? model
        : withGenesisAwayLine(model, spread);
    const market = prices(event.away, event.home, neutral, spread);
    const roles = [away, home].map((t) => room.discordTeamRoleIds?.[t] ?? "");
    const mapped = roles.every(
      (r) =>
        r !== GENESIS_ROLE_ID &&
        bot?.roles.has(r) &&
        Object.values(room.discordTeamRoleIds ?? {}).filter((v) => v === r)
          .length === 1,
    );
    const report = gamePreview(roster, stats, away, home, spread, market.total);
    const series = recordedSeries(room, away, home, stage - 1);
    const text =
      genesisStarterMessage(title, line) +
      (report ? "\n\n" + report.text : "") +
      (series ? "\n" + series : "") +
      "\n\n🎯 Choose a side here or in [Genesis Betting](<" +
      leagueOrigin +
      "/#picks>). 🔒 Your public pick and play-money wager lock when you submit. Neither can be changed.\n📅 Type **830 tonight** and choose your zone, include **8 PM ET**, or use /schedule. Proposing a time confirms your side. Your opponent can react 👍 to the kickoff card or original time, reply **sounds good**, or tap **Confirm kickoff**.\n📺 Coaches, paste your Twitch or YouTube stream here at kickoff to close picks. Genesis checks Dynasty for the final.";
    const include = edit?.include ?? true;
    if (include) {
      if (!mapped)
        blockers.push(
          title + " · Check both Discord roles or leave this matchup out.",
        );
      jobs.push({
        key: id,
        title,
        model,
        line,
        text,
        roles,
        forecast: report?.prediction,
      });
    }
    games.push({
      ...base,
      state: "",
      display: line.displayLine,
      line: market,
      draft: {
        include,
        neutral,
        text,
        model: signedAwayLine(model),
        notes: model.notes,
        mapped,
      },
    });
  }
  const move = d.ahead === 1 && (!patch || patch.stage < stage);
  const changes = move || sendPrompt || jobs.length > 0;
  const prior =
    move && !patch ? modelReport(room).weeks[room.currentWeek - 1] : undefined;
  const saved = room.lastWeekReview;
  const previous = prior
    ? {
        week: prior.week,
        lines: reportSummary(prior),
        pending: ungraded(room),
        checkpoint:
          saved?.year === year && saved.stage === room.currentWeek
            ? saved
            : null,
      }
    : null;
  const view = {
    purpose,
    previous,
    year,
    label,
    from: formatWeekLabel(room.currentWeek),
    syncedAt,
    move,
    changes,
    deadline,
    startAt,
    endAt,
    needsPlan,
    preview: !!patch,
    blockers,
    verified: d.matched,
    total: d.coaches.length,
    ready: d.coaches.filter((c) => c.roomReady || (c.eaReady && !c.autoPilot))
      .length,
    ratingCount: d.ratings,
    holds: d.coaches.filter((c) => c.note).map((c) => c.team + " · " + c.note),
    cpu: d.games.filter((g) => g.kind === "CPU"),
    byes: d.coaches.filter((c) => c.game === "Bye").map((c) => c.team),
    games,
    count: jobs.length,
    check: {
      seen,
      postedAt,
      drafted,
      canPrompt,
      include: sendPrompt,
      coverage,
      posts: tags ? posts.map(tags.display) : posts,
      recap,
      withRecap: !!recap && options.recap !== false,
      text: message.content!,
    },
  };
  const revision = fingerprint([
    view,
    art,
    posts,
    room,
    patch?.version,
    snap.league.data_version,
    jobs,
    coverage ? weeklyChannel : null,
    process.env.DISCORD_CHANNEL_ID,
    process.env.DISCORD_APPLICATION_ID,
  ]);
  return {
    posts,art,guild:bot?.guildId,
    data: { ...view, revision },
    jobs,
    message,
    weeklyChannel,
    checkKey,
    target: patch ? target : { ...target, players: rated.players },
    stage,
    window,
  };
}
export type Plan = ReturnType<typeof prepareWeek>;
export type WeekReview = Plan["data"];
export function verifyApproval(plan: Plan, revision: unknown) {
  if (
    (plan.data.purpose === "lines" &&
      (plan.data.move ||
        plan.data.check.include ||
        !plan.jobs.length ||
        plan.stage !== plan.target.currentWeek)) ||
    ((plan.data.move || plan.data.check.include) &&
      !realMessage(formatAdvanceWindow(plan.target.advanceWindow))) ||
    !plan.data.changes ||
    plan.data.blockers.length ||
    plan.data.revision !== revision
  )
    throw new ReviewError(
      "The week changed or needs review. Prepare again before approving.",
    );
}
