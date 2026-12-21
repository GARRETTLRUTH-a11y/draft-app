import type { Board } from "./roomDraft";
import {
  withPlayerMarkedReady,
  type SeasonData,
  type ExtensionRequest,
  type AdvanceWindow,
  type ReminderSchedule,
  type GenesisPickMatchup,
} from "./season";
import { settleGenesisMatchupByScore } from "./genesisPicks";
import { teamKey, weekNumber } from "./dynasty";

export type Patch = {
  access?: import("./coachAccess").Grant[];
  version: number;
  season: number;
  stage: number;
  board?: Board;
  stagedRoom?: Patch;
  showStaged?: boolean;
  marks: { id: number; name: string; team: string; via: "RTA" | "Discord" }[];
  extensions: ExtensionRequest[];
  cleared?: string[];
  window?: AdvanceWindow | null;
  reminders?: ReminderSchedule[];
  bankrollStartedAt?: string;
  games: GenesisPickMatchup[];
  messages: import("./discordCards").Dispatch[];
  events?: string[];
  botStage?: number;
  preparedPromptStage?: number;
  discordReceipts?: string[];
  previewRoles?: Record<string, string>;
};
export function blank(season: number, stage: number): Patch {
  return {
    version: 0,
    season,
    stage,
    marks: [],
    extensions: [],
    games: [],
    messages: [],
  };
}
export function startWeek(p: Patch, stage: number): Patch {
  if (stage === p.stage) return p;
  return {
    ...p,
    stage,
    marks: [],
    extensions: [],
    cleared: [],
    window: undefined,
  };
}
export function sameMatch(
  m: GenesisPickMatchup,
  year: number,
  stage: number,
  a: string,
  h: string,
) {
  return (
    m.seasonYear === year &&
    (m.seasonWeek ?? (weekNumber(m.stage || "", year) ?? -2) + 1) === stage &&
    [teamKey(m.awayTeam), teamKey(m.homeTeam)].sort().join("|") ===
      [teamKey(a), teamKey(h)].sort().join("|")
  );
}
// Always re-read the original room. Preview check-ins are additive and never
// survive a week change, season rollover, or reassignment to another coach.
export function overlay(base: SeasonData, p: Patch) {
  if (p.season !== base.seasonYear) return base;
  let room: SeasonData = {
    ...base,
    discordTeamRoleIds: { ...p.previewRoles, ...base.discordTeamRoleIds },
    reminders: p.reminders ?? base.reminders,
  };
  if (p.stage > room.currentWeek) {
    room = {
      ...room,
      currentWeek: p.stage,
      periodLabel: null,
      advanceWindow: null,
      dynastyWeek: undefined,
      readyPlayerIdsByWeek: { ...room.readyPlayerIdsByWeek, [p.stage]: [] },
      extensionRequests: [],
    };
  }
  if (p.stage === room.currentWeek) {
    for (const mark of p.marks)
      if (
        room.players.some(
          (t) =>
            t.id === mark.id &&
            t.name === mark.name &&
            (t.team || "") === mark.team,
        )
      )
        room = withPlayerMarkedReady(room, mark.id, p.stage);
    room = {
      ...room,
      advanceWindow: p.window === undefined ? room.advanceWindow : p.window,
      extensionRequests: [
        ...p.extensions,
        ...room.extensionRequests.filter(
          (e) =>
            !p.cleared?.includes(e.id) &&
            !p.extensions.some((s) => s.id === e.id),
        ),
      ],
    };
  }
  if (p.games.length) {
    const matches = [...(room.genesisPicks?.matchups ?? [])];
    for (const g of p.games) {
      let index = matches.findIndex((m) => m.id === g.id);
      if (index < 0) {
        const same = matches.findIndex((m) =>
          sameMatch(m, g.seasonYear, g.seasonWeek!, g.awayTeam, g.homeTeam),
        );
        if (same < 0) {
          matches.push(g);
          continue;
        }
        // Preserve tickets if a confirmed room game arrives after a preview line.
        if (!g.marketPicks?.length && !Object.keys(g.picks).length) continue;
        const original = matches[same];
        if (
          original.awayTeam === g.awayTeam &&
          original.homeTeam === g.homeTeam
        )
          index = same;
        else continue;
      }
      const live = matches[index];
      const final = live.status === "settled" || live.status === "voided";
      const earlier =
        live.scheduledKickoffAt &&
        (!g.scheduledKickoffAt ||
          Date.parse(live.scheduledKickoffAt) <
            Date.parse(g.scheduledKickoffAt));
      if (
        live.awayLine !== g.awayLine &&
        !g.marketPicks?.length &&
        !Object.keys(g.picks).length
      )
        continue;
      const keepLine = live.awayLine !== g.awayLine;
      matches[index] = {
        ...(final ? live : g),
        id: g.id,
        scheduledKickoffAt: earlier
          ? live.scheduledKickoffAt
          : g.scheduledKickoffAt,
        marketPicks: g.marketPicks,
        status: final
          ? live.status
          : (keepLine || live.status === "locked") && g.status === "open"
            ? "locked"
            : g.status,
        picks: {
          ...g.picks,
          ...live.picks,
          ...Object.fromEntries(
            Object.entries(g.picks).filter(([, p]) => p.lockedPrice),
          ),
        },
      };
    }
    room = {
      ...room,
      genesisPicks: {
        ...room.genesisPicks,
        bankrollStartedAt:
          room.genesisPicks?.bankrollStartedAt ?? p.bankrollStartedAt,
        matchups: matches,
      },
    };
    for (const g of p.games)
      if (
        g.status === "settled" &&
        matches.some(
          (m) => m === g || (m.id === g.id && m.settledAt === g.settledAt),
        )
      ) {
        const result = settleGenesisMatchupByScore(
          room,
          g.id,
          g.finalAwayScore!,
          g.finalHomeScore!,
          g.settledAt,
        );
        if ("seasonData" in result) room = result.seasonData;
      }
  }
  return room;
}
