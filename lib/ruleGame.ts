import type { SeasonData, GenesisPickMatchup as Match } from "./season";
import { settleGenesisMatchupByScore } from "./genesisPicks";
import { lineWeek, scored } from "./modelReport";
import { patchMatch } from "./pvpWatch";
import { thisWeek } from "./playerWeek";
import { cpuMatch } from "./autopilot";
import { type Decision, type Ruling, pendingRuling } from "./rulings";

export class InvalidRuling extends Error {}
export type Input = {
  id: string;
  kind: Decision;
  note: string;
  quarter?: string;
  clock?: string;
  stream?: string;
  winner?: string;
  away?: number;
  home?: number;
};
function record(room: SeasonData, m: Match, ruling: Ruling) {
  return patchMatch(room, {
    ...m,
    ruling,
    previousRulings: [
      ...(m.previousRulings || []),
      ...(m.ruling ? [m.ruling] : []),
    ],
  });
}
export function reportDisconnect(
  room: SeasonData,
  m: Match,
  at = new Date().toISOString(),
) {
  if (
    !thisWeek(room, m) ||
    cpuMatch(room, m) ||
    m.cpuOnly ||
    !["open", "locked"].includes(m.status) ||
    m.ruling?.kind === "reported" ||
    (m.ruling && m.ruling.kind !== "replay")
  )
    return null;
  return record(
    room,
    {
      ...m,
      status: "locked",
      lockedAt: m.lockedAt || at,
      watch: { since: Date.parse(at), review: true, delayed: true, sync: true },
    },
    {
      kind: "reported",
      at,
      note: "Reported in the Discord matchup thread. Awaiting a commissioner ruling.",
    },
  );
}
export function ruleGame(
  room: SeasonData,
  input: Input,
  at = new Date().toISOString(),
) {
  const matches =
    room.genesisPicks?.matchups.filter((x) => x.id === input?.id) ?? [];
  const m = matches[0];
  if (
    matches.length !== 1 ||
    m.cpuOnly ||
    cpuMatch(room, m) ||
    lineWeek(m) === null ||
    m.status === "voided"
  )
    throw new InvalidRuling("Choose an eligible PvP matchup.");
  const { kind, note, quarter = "", clock = "", stream = "", winner } = input;
  if (
    !["accept", "replay", "played", "sim", "force", "forfeit", "void"].includes(
      kind,
    )
  )
    throw new InvalidRuling("Choose a commissioner ruling.");
  if (typeof note !== "string" || !note.trim() || note.length > 500)
    throw new InvalidRuling("Add a short note for league history.");
  if (
    typeof quarter !== "string" ||
    !["", "Q1", "Q2", "Q3", "Q4", "OT"].includes(quarter) ||
    typeof clock !== "string" ||
    (clock &&
      (!quarter || !/^([0-9]|0[0-9]|1[0-4]):[0-5]\d$|^15:00$/.test(clock)))
  )
    throw new InvalidRuling("Use a quarter and a clock such as 3:12.");
  if (
    typeof stream !== "string" ||
    stream.length > 500 ||
    (stream &&
      !/^https:\/\/(?:(?:www|m|clips)\.)?(?:youtube\.com|youtu\.be|twitch\.tv)\/[^\s\\]+$/i.test(
        stream,
      ))
  )
    throw new InvalidRuling("Use a Twitch or YouTube link.");
  if (m.ruling && !pendingRuling(m) && kind !== m.ruling.kind)
    throw new InvalidRuling(
      "This ruling is final. Only its notes can be edited.",
    );
  const ruling: Ruling = {
    kind,
    at,
    note: note.trim(),
    quarter,
    clock,
    stream,
  };
  if (m.status === "settled") {
    if (
      !scored(m) ||
      !["accept", "played"].includes(kind) ||
      (kind === "played" && m.ruling?.kind !== "played") ||
      input.away !== m.finalAwayScore ||
      input.home !== m.finalHomeScore
    )
      throw new InvalidRuling(
        "A settled game can only be annotated at its existing score.",
      );
    return record(room, m, ruling);
  }
  if (
    kind === "played" &&
    !(
      m.ruling?.kind === "replay" ||
      m.previousRulings?.some((r) => r.kind === "replay")
    )
  )
    throw new InvalidRuling("This game has no approved replay.");
  if (kind === "replay") {
    return record(
      room,
      {
        ...m,
        status: "locked",
        lockedAt: m.lockedAt || at,
        watch: { since: Date.parse(at), delayed: true, review: true },
      },
      ruling,
    );
  }
  if (kind === "force" || kind === "forfeit") {
    if (!winner || ![m.awayTeam, m.homeTeam].includes(winner))
      throw new InvalidRuling("Choose the awarded winner.");
    ruling.winner = winner;
  }
  if (kind === "sim" && winner)
    throw new InvalidRuling("Fair Sim cannot award a winner.");
  if (
    kind === "sim" ||
    kind === "force" ||
    kind === "forfeit" ||
    kind === "void"
  ) {
    return record(
      room,
      {
        ...m,
        status: "voided",
        voidedAt: at,
        threadPlan: undefined,
        scheduledKickoffAt: undefined,
        scheduledKickoffTimeZone: undefined,
        kickoffProposal: m.kickoffProposal
          ? { ...m.kickoffProposal, status: "expired", dirty: false }
          : undefined,
        voidReason:
          kind === "sim"
            ? "auto_sim"
            : kind === "force"
              ? "force_win"
              : kind === "forfeit"
                ? "forfeit"
                : "void",
        watch: undefined,
      },
      ruling,
    );
  }
  if (
    ![input.away, input.home].every(
      (n) => Number.isInteger(n) && n! >= 0 && n! <= 255,
    ) ||
    input.away === input.home
  )
    throw new InvalidRuling("Enter a non-tied final from 0 to 255.");
  // The commissioner may resolve a pending report. Legacy score entry points may not.
  const settled = settleGenesisMatchupByScore(
    patchMatch(room, { ...m, ruling: undefined }),
    m.id,
    input.away!,
    input.home!,
    at,
  );
  if ("error" in settled) throw new InvalidRuling(settled.error);
  return record(
    settled.seasonData,
    { ...settled.matchup, ruling: m.ruling },
    ruling,
  );
}
