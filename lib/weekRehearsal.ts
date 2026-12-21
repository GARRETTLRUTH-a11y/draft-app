import { roomConsole, type Input } from "./roomConsole";
import { blank } from "./roomPreview";
import { weekNumber, ReviewError } from "./dynasty";
import { gameButtons, weekButtons, payloads } from "./discordCards";

// Deliberately no store, network or transport. Use the schedule and roster,
// discard historical tickets and simulate cleared holds only on this copy.
export function rehearse(
  base: Parameters<typeof roomConsole>[0],
  board: Parameters<typeof roomConsole>[2],
  snapshot: NonNullable<Parameters<typeof roomConsole>[3]>,
  league: number,
  now = Date.now(),
) {
  const room = structuredClone(base);
  const snap = structuredClone({
    league: snapshot.league,
    schedule: snapshot.schedule,
    members: snapshot.members,
    standings: snapshot.standings,
  });
  room.genesisPicks = undefined;
  room.extensionRequests = [];
  room.players = room.players.map((p) => ({
    ...p,
    onVacation: false,
    noResponse24h: false,
  }));
  let state = blank(room.seasonYear, room.currentWeek);
  const read = () => roomConsole(room, state, board, snap, league, now);
  const act = (input: Input) => {
    state = read().apply(input);
  };
  const d = read().data;
  if (d.warning || !d.next)
    throw new ReviewError("A current regular-season sync is needed.");
  const { season, stage } = d;
  act({ action: "queue", value: "announcement" });
  if (d.proposed.length) act({ action: "openAll" });
  const games = read().data.lines.filter(
    (g) => g.marketLine && g.status === "open",
  );
  const day = new Date(now + 86400000).toISOString().slice(0, 10);
  for (const g of games) {
    const player = d.coaches.find((c) => c.team === g.away)!.id;
    act({
      action: "discord",
      control: gameButtons(season, stage, g)[0][0].custom_id,
      player,
      value: day + "T18:00",
      zone: "ET",
    });
    const timed = read().data.lines.find((x) => x.key === g.key)!;
    for (const row of gameButtons(season, stage, timed).slice(1))
      act({ action: "discord", control: row[0].custom_id, player, stake: 10 });
  }
  const waiting = d.coaches.filter((c) => !c.ready);
  for (const c of waiting)
    act({
      action: "discord",
      control: weekButtons(season, stage)[0][0].custom_id,
      player: c.id,
    });
  let simulated = 0;
  for (const g of snap.schedule.data) {
    if (
      g.played ||
      g.season !== season ||
      weekNumber(g.displayed_week, season) !== stage - 1 ||
      g.kind === "cpu_vs_cpu"
    )
      continue;
    g.played = true;
    g.away.score = 31;
    g.home.score = 24;
    simulated++;
  }
  const end = read().data;
  const graded = end.lines.filter((g) => g.autoGraded);
  const tickets = graded.reduce((n, g) => n + g.votes.length, 0);
  const complete =
    end.ready === end.coaches.length &&
    end.remaining === 0 &&
    tickets === games.length * 3 &&
    games.length === d.proposed.length;
  if (complete) act({ action: "advance", confirm: true });
  const after = read().data;
  const rollover =
    complete &&
    after.stage === stage + 1 &&
    after.ready === 0 &&
    state.messages[0]?.name === "Week advance";
  const silent = state.messages.every((m) =>
    payloads(m).every((o) => !o.allowed_mentions.parse.length),
  );
  return {
    week: d.label,
    ready: end.ready,
    teams: end.coaches.length,
    checkins: waiting.length,
    simulated,
    threads: games.length,
    tickets,
    rollover,
    silent,
    passed: rollover && silent,
    steps: state.messages
      .slice()
      .reverse()
      .map((m) => m.name + (m.thread ? " · " + m.thread : "")),
  };
}
export type Rehearsal = ReturnType<typeof rehearse>;
