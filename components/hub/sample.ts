import type { Review } from "@/lib/dynasty";
import {
  createSeasonDataFromDraft,
  type SeasonData,
  type GenesisPickMatchup,
} from "@/lib/season";
const schools = [
  "Baylor",
  "Houston",
  "LSU",
  "Tennessee",
  "SMU",
  "Missouri",
  "Illinois",
  "NC State",
];
const drafters = schools.map((_, index) => ({
  id: index + 1,
  name: "Coach " + String.fromCharCode(65 + index),
}));
function line(
  a: number,
  h: number,
  spread: number,
  score?: [number, number],
): GenesisPickMatchup {
  const awayTeam = schools[a],
    homeTeam = schools[h];
  const favorite = spread > 0 ? homeTeam : awayTeam;
  const id = "example-" + a;
  const createdAt = "2029-10-09T15:00:00Z";
  return {
    id,
    awayTeam,
    homeTeam,
    favorite,
    neutral: false,
    awayLine: spread,
    spread: Math.abs(spread),
    displayLine: favorite + " −" + Math.abs(spread),
    threadId: id,
    threadName: awayTeam + " at " + homeTeam,
    createdAt,
    seasonYear: 2029,
    seasonWeek: 9,
    stage: "Week 8",
    status: score ? "settled" : "open",
    finalAwayScore: score?.[0],
    finalHomeScore: score?.[1],
    atsWinner: score ? "home" : undefined,
    isGameOfWeek: a === 2,
    picks: score
      ? {
          c: {
            discordUserId: "c",
            discordUsername: "Coach C",
            side: "home",
            wager: 75,
            pickedAt: createdAt,
          },
          d: {
            discordUserId: "d",
            discordUsername: "Coach D",
            side: "away",
            wager: 25,
            pickedAt: createdAt,
          },
          e: {
            discordUserId: "e",
            discordUsername: "Coach E",
            side: "home",
            wager: 35,
            pickedAt: createdAt,
          },
        }
      : {},
  };
}
export const initial: SeasonData = {
  ...createSeasonDataFromDraft("Genesis 27", "sample", {
    drafters,
    picks: drafters.map((d, i) => ({
      drafter: d.name,
      item: { name: schools[i] },
    })),
  }),
  seasonYear: 2029,
  currentWeek: 9,
  readyPlayerIdsByWeek: { 9: [2, 6] },
  genesisPicks: {
    matchups: [line(1, 0, 3.5, [24, 31]), line(2, 3, -3.5), line(5, 4, 2.5)],
  },
  extensionRequests: [
    {
      id: "demo",
      week: 9,
      playerId: 7,
      status: "pending",
      requestedAt: "2029-10-10",
      requestedUntilDate: "2029-10-12",
    },
  ],
};
const games = [
  { away: "Houston", home: "Baylor", final: "24–31" },
  { away: "LSU", home: "Tennessee", final: null },
  { away: "Missouri", home: "SMU", final: null },
];
export function example(room: SeasonData): Review {
  return {
    week: {
      stage: 9,
      label: "Week 8",
      year: 2029,
      syncedAt: "2029-10-10T12:30:00Z",
      games,
    },
    queue: games.slice(1),
    warnings: [
      "NC State has no unique match. Its check-in will stay unchanged.",
    ],
    rows: room.players.map((p, i) => {
      const roomReady = room.readyPlayerIdsByWeek[9].includes(p.id);
      const eaReady = i === 7 ? null : [0, 1, 4, 6].includes(i);
      const note = i === 6 ? "Extension" : i === 7 ? "Check team" : "";
      return {
        id: p.id,
        team: p.team!,
        name: p.name,
        roomReady,
        eaReady,
        note,
        result: [
          "W 31–24",
          "L 24–31",
          "at Tennessee",
          "vs LSU",
          "vs Missouri",
          "at SMU",
          "Bye",
          "",
        ][i],
        eligible: !!eaReady && !roomReady && !note,
        ratings: i === 7 ? undefined : [89 - i, 91 - i, 87 - i],
      };
    }),
  };
}
