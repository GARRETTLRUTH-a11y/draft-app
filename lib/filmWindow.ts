import { SEASON_STAGE_LABELS } from "./season";

const finalStage = SEASON_STAGE_LABELS.indexOf("CFP National Championship");
export const championshipWeek = finalStage - 1;

// League stages include preseason. Game and clip weeks start at zero.
export const filmWeekName = (week: number) =>
  week < 0 ? "Preseason" : (SEASON_STAGE_LABELS[week + 1] ?? "Offseason");

export function filmWindow(currentWeek: number) {
  const game = currentWeek - 1;
  const week = Math.min(championshipWeek, game);
  const votingWeek = game > championshipWeek + 1 ? -1 : game - 1;
  return {
    week,
    votingWeek: Math.max(-1, votingWeek),
    afterTitle: game > championshipWeek,
  };
}

export function publication(currentWeek: number, week: number) {
  const window = filmWindow(currentWeek);
  if (!Number.isInteger(week) || week < 0 || week > window.week)
    return "unavailable";
  if (week === window.votingWeek) return "publish";
  if (!window.afterTitle && week === window.week) return "schedule";
  return "archive";
}

export function readyForDelivery(
  ballot: {
    season: number;
    week: number;
    round: number;
    opened?: number;
    sent: string[];
  },
  room: { seasonYear: number; currentWeek: number },
) {
  // Finish partial deliveries and settle opened ballots even after the week changes.
  if (ballot.opened || ballot.round || ballot.sent.length) return true;
  return (
    ballot.season === room.seasonYear &&
    publication(room.currentWeek, ballot.week) === "publish"
  );
}
