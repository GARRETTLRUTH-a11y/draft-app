import { createHash, randomUUID } from "node:crypto";
import {
  type SeasonData,
  formatWeekLabel,
  formatAdvanceWindow,
  buildWeekSummary,
  SEASON_STAGE_LABELS,
  type GenesisPickMatchup,
} from "./season";
import { applyReview, ReviewError, teamKey } from "./dynasty";
import { buildWeeklyPreview, type WeeklyView } from "./weeklyPreview";
import { type readSnapshot } from "./readDynasty";
import { gradePreview } from "./previewGrading";
import { prices, offer, markets, type Market } from "./sportsbook";
import { buildBook } from "./bookSnapshot";
import {
  buildGenesisLine,
  withGenesisAwayLine,
  genesisStarterMessage,
} from "./genesisLines";
import {
  createGenesisPickMatchup,
  signedAwayLine,
  settleGenesisMatchupByScore,
  voidGenesisMatchup,
} from "./genesisPicks";
import {
  saveGenesisPick,
  tickets,
  pickHistory,
  balanceHistory,
  genesisBankrollRows,
  GENESIS_STARTING_BANKROLL,
} from "./pickLedger";
import { buildDiscordMessage } from "./discordMessages";
import {
  overlay,
  blank,
  startWeek,
  sameMatch,
  type Patch,
} from "./roomPreview";
import { draftMove, handoff, type Board } from "./roomDraft";

import {
  weekButtons,
  gameButtons,
  kickoffButton,
  type Dispatch,
} from "./discordCards";
import { discordAction } from "./discordActions";
import { queue, thread, resultCard } from "./discordOutbox";
type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;
export type Input = {
  action: string;
  control?: string;
  zone?: string;
  value?: string;
  player?: number;
  game?: string;
  away?: string;
  home?: string;
  neutral?: boolean;
  line?: number;
  featured?: boolean;
  time?: string;
  scoreA?: number;
  scoreH?: number;
  side?: "away" | "home";
  stake?: number;
  market?: Market;
  reason?: string;
  account?: string;
  confirm?: boolean;
};
const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 24);
const clean = (v: string) => v.replace(/@/g, "＠").slice(0, 5000);
const isDate = (s: string) =>
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s);
function requireThat(
  ok: unknown,
  message = "Check the selection and refresh the room.",
): asserts ok {
  if (!ok) throw new ReviewError(message);
}
// A completed draft can exercise the full next-season flow. The current
// season and its scheduled feeds always stay on the original room.
export function roomConsole(
  base: SeasonData,
  stored: Patch,
  original: Board,
  snap: Snapshot | null,
  league: number,
  now = Date.now(),
) {
  const next =
    stored.showStaged && stored.board?.sealed
      ? handoff(stored.board, base.seasonYear)
      : null;
  const active = next
    ? {
        ...(stored.stagedRoom ?? blank(next.seasonYear, 0)),
        version: stored.version,
        board: stored.board,
      }
    : stored;
  const current = workspace(
    next ?? base,
    active,
    original,
    next ? null : snap,
    league,
    now,
  );
  const data = {
    ...current.data,
    workingDraft: !!stored.board,
    staging: !!next,
    baseLabel: base.periodLabel || formatWeekLabel(base.currentWeek),
  };
  function apply(input: Input, verifiedDiscord?: string): Patch {
    if (input.action === "switchSeason") {
      requireThat(stored.board?.sealed);
      return { ...stored, version: stored.version + 1, showStaged: !next };
    }
    if (next) {
      requireThat(
        ![
          "draftReset",
          "newDraft",
          "unseal",
          "stageRoster",
          "schedule",
          "toggle",
        ].includes(input.action),
        "Return to the current season first.",
      );
      const stagedRoom = current.apply(input, verifiedDiscord);
      delete stagedRoom.board;
      return { ...stored, version: stored.version + 1, stagedRoom };
    }
    const result = current.apply(input, verifiedDiscord);
    if (
      ["draftReset", "newDraft", "unseal", "stageRoster"].includes(input.action)
    )
      delete result.stagedRoom;
    return result;
  }
  return { data, apply, quote: current.quote, ownBook: current.ownBook };
}
function workspace(
  base: SeasonData,
  stored: Patch,
  original: Board,
  snap: Snapshot | null,
  league: number,
  now = Date.now(),
) {
  const iso = new Date(now).toISOString();
  let room = overlay(base, stored);
  const book = (() => {
    if (snap)
      try {
        return buildBook(room, snap, league, now);
      } catch {
        /* No trusted schedule. */
      }
    return null;
  })();
  if (book) stored = gradePreview(room, stored, book, now);
  let view: WeeklyView | null = null;
  let warning = "Dynasty unavailable. Only RTA check-ins are counted.";
  if (snap)
    try {
      view = buildWeeklyPreview(room, snap, league, now);
      warning = "";
    } catch (e) {
      if (e instanceof ReviewError) warning = e.message;
    }
  const stage = view?.review.week.stage ?? room.currentWeek;
  const season = base.seasonYear;
  const patch = startWeek(stored, stage);
  room = overlay(base, patch);
  const label = room.periodLabel?.trim() || formatWeekLabel(stage);
  if (view)
    room = applyReview(room, view.review, {
      ready: [],
      ratings: true,
      schedule: true,
    });
  const board = patch.board ?? original;
  const window = room.advanceWindow
    ? formatAdvanceWindow(room.advanceWindow)
    : "Not set";
  const events = book?.fresh ? book.events : [];
  const games = view?.details.games ?? [];
  const all = room.genesisPicks?.matchups ?? [];
  const matches = all.filter(
    (m) =>
      m.seasonYear === season &&
      (sameMatch(m, season, stage, m.awayTeam, m.homeTeam) ||
        ["open", "locked"].includes(m.status)),
  );
  const current = (m: GenesisPickMatchup) =>
    sameMatch(m, season, stage, m.awayTeam, m.homeTeam);
  const find = (a: string, h: string) =>
    all.find((m) => sameMatch(m, season, stage, a, h));
  const coaches = room.players.map((p) => {
    const r = view?.details.coaches.find((r) => r.id === p.id);
    const ext = room.extensionRequests.find(
      (e) => e.week === stage && e.playerId === p.id,
    );
    const rta = room.readyPlayerIdsByWeek[stage]?.includes(p.id) ?? false;
    const ea = r?.eaReady ?? null;
    const issue =
      r?.note ||
      (ext && ext.status !== "denied"
        ? "Extension"
        : p.onVacation
          ? "Vacation"
          : p.noResponse24h
            ? "No response"
            : "");
    return {
      id: p.id,
      name: p.name,
      team: p.team || "",
      game: r?.game || "Schedule unavailable",
      rta,
      ea,
      source: patch.marks.find((m) => m.id === p.id)?.via ?? "RTA",
      ready: rta || !!r?.eligible,
      issue,
      ext: ext
        ? {
            status: ext.status,
            date: ext.requestedUntilDate,
            until: ext.grantedUntil,
            reason: ext.reason,
          }
        : null,
    };
  });
  const ready = coaches.filter((c) => c.ready);
  const holds = coaches.filter((c) => c.issue);
  const summary = buildWeekSummary(
    { ...room, readyPlayerIdsByWeek: { [stage]: ready.map((c) => c.id) } },
    stage,
  );
  function message(type: "summary" | "reminder" | "nudge") {
    const result = buildDiscordMessage({
      type,
      periodHeading: label + " · " + season,
      plannedAdvanceTime: window,
      seasonId: "preview",
      summary,
      pingEveryone: false,
    });
    return clean(
      [
        result?.content,
        ...(result?.embeds?.flatMap((e) => [
          e.title,
          ...(e.fields?.map((f) => f.name + "\n" + f.value) ?? []),
        ]) ?? []),
        holds.length
          ? "Commissioner review · " +
            holds.map((c) => c.team + " (" + c.issue + ")").join(", ")
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  const bot = {
    summary: message("summary"),
    reminder: message("reminder"),
    nudge: message("nudge"),
    announcement:
      view?.details.drafts.announcement ||
      label + " is open. Check in through RTA.",
    results: view?.details.drafts.results || "",
    recap: view?.details.drafts.recap || "",
  };
  const model = (a: string, h: string, n: boolean) => ({
    ...buildGenesisLine(room, a, h, n, view && snap ? snap : undefined),
    stage: label,
    seasonYear: season,
  });
  const proposed = games
    .filter((g) => g.kind === "PvP" && !g.final && !find(g.away, g.home))
    .map((g) => {
      const line = model(g.away, g.home, false);
      return {
        away: g.away,
        home: g.home,
        display: line.displayLine,
        line: signedAwayLine(line),
        confidence: line.confidenceScore,
        history: line.historyGamesUsed,
        notes: line.notes,
        projection: line.projectedAwayScore + "–" + line.projectedHomeScore,
      };
    });
  const ledger = genesisBankrollRows(room);
  const accountId = (key: string) => digest(["account", key]);
  const ticketList = matches.map((m) => {
    const kickoff = m.scheduledKickoffAt;
    const event = events.find((e) =>
      sameMatch(m, season, e.week + 1, e.away.name, e.home.name),
    );
    const aFirst = event && teamKey(m.awayTeam) === teamKey(event.away.name);
    const marketLine =
      event?.status === "scheduled" && event.line && view && current(m)
        ? prices(
            aFirst ? event.away : event.home,
            aFirst ? event.home : event.away,
            m.neutral,
            m.awayLine,
          )
        : null;
    const score = event?.score
      ? aFirst
        ? event.score
        : { away: event.score.home, home: event.score.away }
      : null;
    const closed =
      !current(m) ||
      (!view && !m.id.startsWith("preview-")) ||
      !!(kickoff && !(Date.parse(kickoff) > now)) ||
      !!(event && event.status !== "scheduled") ||
      !!games.find(
        (g) => g.final && sameMatch(m, season, stage, g.away, g.home),
      );
    return {
      key: digest(m.id),
      marketLine,
      autoGraded: m.gradedBy === "dynasty",
      away: m.awayTeam,
      home: m.homeTeam,
      stage: m.stage || formatWeekLabel(m.seasonWeek ?? stage),
      display: m.displayLine,
      opening: m.modelDisplayLine,
      featured: m.isGameOfWeek,
      neutral: m.neutral,
      kickoff,
      status: m.status === "open" && closed ? "locked" : m.status,
      score,
      final:
        m.status === "settled"
          ? m.finalAwayScore + "–" + m.finalHomeScore
          : null,
      winner: m.atsWinner,
      votes: tickets(m).map((p) => ({
        account: accountId(p.discordUserId),
        price: p.price,
        name: p.discordUsername,
        side: p.side,
        wager: p.wager,
      })),
      preview: patch.games.some((g) => g.id === m.id),
    };
  });
  const revision = digest([
    stored.version,
    base,
    stage,
    original,
    snap?.league.data_version,
    coaches,
    proposed,
    ticketList,
  ]);
  const data = {
    revision,
    season,
    stage,
    label,
    storedStage: Math.max(stored.stage, base.currentWeek),
    baseLabel: base.periodLabel || formatWeekLabel(base.currentWeek),
    ahead: stage - base.currentWeek,
    original,
    board,
    staged: board.sealed ? handoff(board, season).players : null,
    coaches,
    window,
    ready: ready.length,
    holds: holds.length,
    remaining: view?.details.remaining ?? null,
    games,
    warning,
    canAdvance: view?.details.readyToReview ?? false,
    syncedAt: view?.review.week.syncedAt,
    unconfirmed: coaches.filter((c) => c.game === "No confirmed game").length,
    warnings: view?.review.warnings ?? [],
    next: SEASON_STAGE_LABELS[stage + 1],
    bot,
    unmapped: room.players
      .filter((p) => !p.team || !room.discordTeamRoleIds?.[p.team])
      .map((p) => p.team || p.name),
    roleCount: room.players.filter(
      (p) => p.team && room.discordTeamRoleIds?.[p.team],
    ).length,
    previewRoles: patch.previewRoles ?? {},
    messages: patch.messages,
    reminders: (room.reminders ?? []).map((r) => ({
      time: r.time,
      days: r.daysOfWeek,
      date: r.date,
      enabled: r.enabled,
      style: r.messageStyle,
    })),
    proposed,
    lines: ticketList,
    total: all.length,
    archive: all
      .filter((m) => !matches.includes(m))
      .map((m) => ({
        stage: m.stage ?? formatWeekLabel(m.seasonWeek ?? 0),
        season: m.seasonYear,
        away: m.awayTeam,
        home: m.homeTeam,
        display: m.displayLine,
        result:
          m.status === "settled"
            ? m.finalAwayScore + "–" + m.finalHomeScore + " · " + m.atsWinner
            : m.status,
      }))
      .reverse(),
    ledger: ledger.map((r) => ({
      key: accountId(r.discordUserId),
      simulated: r.discordUserId.startsWith("test-"),
      testCoach: coaches.find((c) => "test-" + c.id === r.discordUserId)?.id,
      name: r.discordUsername,
      balance: r.bankroll,
      available: r.availableBankroll,
      pending: r.pendingWagers,
      bonus: r.winBonuses,
      settled: r.settledWagers,
    })),
  };
  function apply(input: Input, verifiedDiscord?: string) {
    if (input.action === "discord") input = discordAction(data, input, now);
    const { action, player, value = "" } = input;
    requireThat(
      typeof action === "string" &&
        (input.reason === undefined || typeof input.reason === "string") &&
        (input.away === undefined || typeof input.away === "string") &&
        (input.home === undefined || typeof input.home === "string") &&
        typeof value === "string" &&
        value.length < 250,
    );
    const change = structuredClone(patch);
    change.version++;
    function post(name: string, text: string, options: Partial<Dispatch> = {}) {
      const channel = name.startsWith("Draft")
        ? "draft"
        : ["results", "recap"].includes(name)
          ? "results"
          : "weekly";
      const controls = [
        "summary",
        "announcement",
        "reminder",
        "nudge",
        "Week opening",
      ].includes(name)
        ? weekButtons(season, stage)
        : undefined;
      queue(change, { name, text, time: iso, channel, controls, ...options });
    }
    const coach = coaches.find((c) => c.id === player);
    const idx = ticketList.findIndex((t) => t.key === input.game);
    const match = matches[idx];
    const ticket = ticketList[idx];
    const update = (m: GenesisPickMatchup) => {
      change.games = [...change.games.filter((g) => g.id !== m.id), m];
    };
    function open(
      a: string,
      h: string,
      neutral: boolean,
      line?: number,
      featured = false,
    ) {
      requireThat(
        a !== h &&
          [a, h].every(
            (t) => !!t && coaches.filter((c) => c.team === t).length === 1,
          ),
        "Select two different league teams.",
      );
      requireThat(
        !find(a, h) &&
          !games.some(
            (g) =>
              g.final &&
              [g.away, g.home].includes(a) &&
              [g.away, g.home].includes(h),
          ),
        "That matchup is already listed or final.",
      );
      const calc = model(a, h, neutral);
      requireThat(
        line === undefined ||
          (Number.isFinite(line) &&
            Math.abs(line) <= 100 &&
            Number.isInteger(line * 2)),
        "Use a half-point increment within ±100.",
      );
      const confirmed =
        line === undefined || line === signedAwayLine(calc)
          ? calc
          : withGenesisAwayLine(calc, line);
      const id = "preview-" + randomUUID();
      const title = a + " at " + h;
      const m = createGenesisPickMatchup({
        id,
        threadId: id,
        threadName: title,
        createdAt: iso,
        seasonYear: season,
        seasonWeek: stage,
        stage: label,
        line: confirmed,
        modelLine: calc,
        isGameOfWeek: featured,
      });
      update(m);
      post("PvP thread", genesisStarterMessage(title, confirmed), {
        ...thread(m),
        controls: [[kickoffButton(season, stage, { key: digest(id) })]],
      });
    }
    switch (action) {
      case "role": {
        requireThat(
          coach?.team &&
            !base.discordTeamRoleIds?.[coach.team] &&
            (!value ||
              (/^[1-9]\d{15,19}$/.test(value) &&
                !Object.entries(room.discordTeamRoleIds ?? {}).some(
                  ([team, id]) => id === value && team !== coach.team,
                ))),
          "Choose an unmapped team and a unique Discord role ID.",
        );
        change.previewRoles = { ...change.previewRoles };
        if (value) change.previewRoles[coach.team] = value;
        else delete change.previewRoles[coach.team];
        break;
      }
      case "weekReset":
        return {
          ...change,
          stage: base.currentWeek,
          botStage: undefined,
          cleared: [],
          marks: [],
          extensions: [],
          window: undefined,
        };
      case "reset":
        requireThat(input.confirm === true);
        return {
          ...blank(season, base.currentWeek),
          access: stored.access,
          version: change.version,
        };
      case "draftReset":
        change.board = undefined;
        break;
      case "newDraft":
      case "lottery":
      case "tickets":
      case "pause":
      case "skip":
      case "select":
      case "undo":
      case "stageRoster":
      case "unseal": {
        try {
          change.board = draftMove(board, room, action, value, now);
        } catch (e) {
          throw new ReviewError((e as Error).message);
        }
        if (action === "select")
          post(
            "Draft pick",
            board.order[board.selected.length].name + " selected " + value,
          );
        if (action === "stageRoster")
          post(
            "Draft complete",
            handoff(change.board, season)
              .players.map((p) => p.name + " · " + p.team)
              .join("\n"),
          );
        break;
      }
      case "ready":
      case "discordReady": {
        requireThat(coach && !coach.rta);
        change.marks.push({
          id: coach.id,
          name: coach.name,
          team: coach.team,
          via: action === "ready" ? "RTA" : "Discord",
        });
        post(
          "Ready to advance",
          coach.name + " · " + coach.team + " checked in for " + label,
        );
        break;
      }
      case "request":
      case "grant":
      case "deny":
      case "resolve": {
        requireThat(coach);
        const old = room.extensionRequests.find(
          (e) => e.week === stage && e.playerId === player,
        );
        if (action === "request")
          requireThat(
            (!old || old.status === "denied") &&
              !coach.ready &&
              isDate(value) &&
              (!input.reason ||
                (typeof input.reason === "string" &&
                  input.reason.length <= 180)),
            "Choose a date for a coach who is waiting.",
          );
        else
          requireThat(
            old &&
              (action === "resolve"
                ? old.status === "granted"
                : old.status === "pending"),
          );
        if (action === "grant")
          requireThat(
            Number.isFinite(Date.parse(value)) && Date.parse(value) > now,
            "Pick a future deadline.",
          );
        const ext =
          action !== "request" && old
            ? old
            : {
                id: old?.id ?? randomUUID(),
                playerId: coach.id,
                week: stage,
                requestedUntilDate: value,
                reason: input.reason,
                requestedAt: iso,
                status: "pending" as const,
              };
        change.extensions = change.extensions.filter(
          (e) => e.playerId !== coach.id,
        );
        change.extensions.push({
          ...ext,
          status:
            action === "request"
              ? "pending"
              : action === "grant"
                ? "granted"
                : "denied",
          resolvedAt: action !== "request" ? iso : undefined,
          grantedUntil:
            action === "grant" ? new Date(value).toISOString() : undefined,
        });
        if (action === "resolve") {
          // Clear the hold without sending a misleading denial.
          change.cleared = [...(change.cleared ?? []), ext.id];
          change.extensions = change.extensions.filter((e) => e.id !== ext.id);
        }
        if (action === "request" && old)
          change.cleared = change.cleared?.filter((id) => id !== old.id);
        post("Extension · " + action, coach.team + " · " + label + " " + value);
        break;
      }
      case "window":
        change.window = value.trim()
          ? { customText: value.trim(), date: "", startHour: 0, endHour: 0 }
          : null;
        break;
      case "advance": {
        requireThat(
          input.confirm === true && data.next,
          "Confirm the advance.",
        );
        const next = startWeek(change, stage + 1);
        next.window = value.trim()
          ? { customText: value.trim(), date: "", startHour: 0, endHour: 0 }
          : null;
        next.games = [
          ...change.games.filter((g) => !current(g)),
          ...matches
            .filter(current)
            .map((m) =>
              m.status === "open" ? { ...m, status: "locked" as const } : m,
            ),
        ];
        post(
          "Week advance",
          label +
            " closed · " +
            ready.length +
            "/" +
            coaches.length +
            " ready. " +
            data.next +
            " is open. " +
            value,
          { controls: weekButtons(season, stage + 1) },
        );
        next.messages = change.messages;
        next.botStage = stage + 1;
        return next;
      }
      case "align":
        requireThat(view && stage > base.currentWeek);
        if (change.botStage !== stage) post("Week opening", bot.announcement);
        change.botStage = stage;
        break;
      case "schedule": {
        requireThat(
          /^([01]\d|2[0-3]):[0-5]\d$/.test(value) &&
            (room.reminders?.length ?? 0) < 20,
        );
        change.reminders = [
          ...(room.reminders ?? []),
          {
            id: randomUUID(),
            time: value,
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            enabled: true,
            pingEveryone: false,
            messageStyle: "full",
          },
        ];
        break;
      }
      case "toggle": {
        const index = Number(value);
        requireThat(room.reminders?.[index]);
        change.reminders = room.reminders.map((r, i) =>
          index === i ? { ...r, enabled: !r.enabled } : r,
        );
        break;
      }
      case "queue":
        requireThat(
          Object.hasOwn(bot, value) && bot[value as keyof typeof bot],
        );
        post(value, bot[value as keyof typeof bot]);
        break;
      case "openAll":
        requireThat(proposed.length);
        for (const g of proposed) open(g.away, g.home, false);
        break;
      case "open":
        open(
          input.away || "",
          input.home || "",
          input.neutral === true,
          input.line,
          input.featured === true,
        );
        break;
      case "kickoff":
        requireThat(
          match && ticket.status === "open" && Date.parse(value) > now,
          "Choose a future kickoff.",
        );
        update({
          ...match,
          scheduledKickoffAt: new Date(value).toISOString(),
          autoLockAtKickoff: true,
        });
        post(
          "Kickoff",
          match.threadName +
            " · <t:" +
            Math.floor(Date.parse(value) / 1000) +
            ":F>" +
            " · Away coach streams. Picks close at kickoff." +
            (ticket.marketLine
              ? "\n" +
                ticket.display +
                " · Moneyline " +
                ticket.marketLine.awayML +
                " / " +
                ticket.marketLine.homeML +
                " · O/U " +
                ticket.marketLine.total
              : ""),
          {
            ...thread(match),
            controls: gameButtons(season, stage, {
              ...ticket,
              kickoff: new Date(value).toISOString(),
            }),
          },
        );
        break;
      case "lock":
        requireThat(match && match.status === "open");
        update({ ...match, status: "locked", lockedAt: iso });
        post("Picks closed", match.threadName, thread(match));
        break;
      case "pick": {
        requireThat(
          match &&
            ticket.status === "open" &&
            (input.side === "away" || input.side === "home"),
        );
        const user = ledger.find(
          (r) => accountId(r.discordUserId) === input.account,
        );
        requireThat(user || coach);
        const market = input.market === undefined ? "spread" : input.market;
        requireThat(markets.includes(market), "Unknown market.");
        // Only commissioner simulations on synthetic accounts can test an
        // untimed manual spread. Every linked account requires a verified game.
        if (verifiedDiscord || user || market !== "spread") {
          requireThat(
            ticket.marketLine &&
              ticket.kickoff &&
              Date.parse(ticket.kickoff) > now,
            "A verified matchup and future kickoff are required.",
          );
        }
        const selection = ticket.marketLine
          ? offer(ticket.marketLine, market, input.side)
          : undefined;
        const result = saveGenesisPick(
          room,
          match.id,
          {
            side: input.side,
            wager: input.stake,
            discordUserId:
              verifiedDiscord ?? user?.discordUserId ?? "test-" + coach!.id,
            discordUsername: verifiedDiscord
              ? coach!.name
              : (user?.discordUsername ?? "Test · " + coach!.name),
            team: user
              ? all
                  .flatMap(tickets)
                  .filter(
                    (p) => p.discordUserId === user.discordUserId && p.team,
                  )
                  .sort((a, b) => b.pickedAt.localeCompare(a.pickedAt))[0]?.team
              : coach?.team,
            pickedAt: iso,
          },
          selection,
        );
        if (!result.ok) throw new ReviewError(result.error);
        const saved = result.seasonData.genesisPicks!;
        change.bankrollStartedAt = saved.bankrollStartedAt;
        const placed = saved.matchups.find((m) => m.id === match.id)!;
        update(placed);
        post(
          "Pick recorded",
          match.threadName + " · " + tickets(placed).length + " tickets",
          thread(match),
        );
        break;
      }
      case "final":
      case "void": {
        requireThat(
          match && ticket.status !== "settled" && ticket.status !== "voided",
        );
        const a = ticket.score?.away ?? input.scoreA,
          h = ticket.score?.home ?? input.scoreH;
        if (action === "final")
          requireThat(
            a !== h &&
              [a, h].every(
                (n) =>
                  typeof n === "number" &&
                  Number.isInteger(n) &&
                  n >= 0 &&
                  n <= 255,
              ),
            "Check the final score.",
          );
        const result =
          action === "void"
            ? voidGenesisMatchup(
                room,
                match.id,
                value === "force_win" ? "force_win" : "auto_sim",
                iso,
              )
            : settleGenesisMatchupByScore(room, match.id, a!, h!, iso);
        if ("error" in result) throw new ReviewError(result.error);
        update(
          result.seasonData.genesisPicks!.matchups.find(
            (g) => g.id === match.id,
          )!,
        );
        queue(change, resultCard(result.matchup, iso));
        break;
      }
      default:
        throw new ReviewError("Unknown action.");
    }
    return change;
  }
  return {
    data,
    apply,
    ownBook: (discord?: string) => {
      const row = discord
        ? ledger.find((r) => r.discordUserId === discord)
        : null;
      return {
        available: discord
          ? (row?.availableBankroll ?? GENESIS_STARTING_BANKROLL)
          : null,
        pending: row?.pendingWagers ?? 0,
        balance: discord ? (row?.bankroll ?? GENESIS_STARTING_BANKROLL) : null,
        net: row?.profitLoss ?? 0,
        bonus: row?.winBonuses ?? 0,
        activity: discord ? balanceHistory(room, discord) : [],
        history: discord ? pickHistory(all, discord) : [],
        lines: ticketList.map(
          (
            {
              key,
              away,
              home,
              display,
              status,
              kickoff,
              final,
              winner,
              marketLine,
              autoGraded,
            },
            i,
          ) => {
            const pick = discord ? matches[i].picks[discord] : undefined;
            return {
              key,
              away,
              home,
              display,
              status,
              kickoff,
              final,
              winner,
              marketLine,
              autoGraded,
              mine: discord
                ? tickets(matches[i])
                    .filter((p) => p.discordUserId === discord)
                    .map((p) => ({ price: p.price, stake: p.wager }))
                : [],
              pick: pick ? { side: pick.side, wager: pick.wager } : null,
            };
          },
        ),
      };
    },
    quote: (a: string, h: string, n: boolean) => {
      requireThat(
        a &&
          h &&
          a !== h &&
          [a, h].every((t) => coaches.some((c) => c.team === t)),
      );
      const q = model(a, h, n);
      return {
        display: q.displayLine,
        spread: signedAwayLine(q),
        projection: q.projectedAwayScore + "–" + q.projectedHomeScore,
        confidence: q.confidenceScore,
        history: q.historyGamesUsed,
        notes: q.notes,
      };
    },
  };
}
export type ConsoleData = ReturnType<typeof roomConsole>["data"];
