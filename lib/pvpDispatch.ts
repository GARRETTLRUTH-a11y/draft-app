import type { SupabaseClient } from "@supabase/supabase-js";
import type { SeasonData, GenesisPickMatchup as Match } from "./season";
import { genesisRoom } from "./genesisRelease";
import {
  syncGenesisLeaderboard,
  syncGenesisStarterButtons,
  syncGenesisPickSummary,
  postGenesisFinalToThread,
} from "./genesisPicks";
import { patchMatch } from "./pvpWatch";
import { readWagerRoom, replace } from "./wagerStore";
import { verifyThread } from "./pvpStream";
import { thisWeek } from "./playerWeek";

export function promptButtons(m: Match, paused = false) {
  const token = Date.parse(m.resultPromptSentAt || m.lockedAt!);
  const button = (label: string, action: string) => ({
    type: 2,
    style: 2,
    label,
    custom_id: `pvp:${action}:${m.id}:${token}`,
  });
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: "Submit Final",
          custom_id: `genesis_final_score:${genesisRoom}:${m.id}`,
        },
        ...(paused
          ? [button("Resume Game", "resume")]
          : [
              ...(m.resultPromptSentAt
                ? [button("Still Playing", "wait")]
                : []),
              button("Game Delayed", "delay"),
            ]),
        button("Report disconnect", "report"),
      ],
    },
  ];
}

async function post(room: SeasonData, m: Match) {
  const { kind, at } = m.watch!.notice!;
  const nonce = String(at) + m.threadId.slice(-10);
  if (kind === "final") {
    if (m.status !== "settled" || m.gradedBy !== "dynasty") return true;
    return postGenesisFinalToThread({
      matchup: m,
      seasonData: room,
      awayScore: m.finalAwayScore!,
      homeScore: m.finalHomeScore!,
      atsWinner: m.atsWinner!,
      nonce,
    });
  }
  if (m.status !== "locked") return true;
  const prompt = kind === "ask";
  const teams = `**${m.awayTeam} ${m.neutral ? "vs." : "@"} ${m.homeTeam}**`;
  const content = prompt
    ? [
        "🏁 **Game finished?**",
        teams,
        m.watch?.review
          ? "This result needs review. Confirm a played final or ask the commissioner to void a simulation or force win."
          : "Genesis hasn’t confirmed the final yet. If the game is over, use **/final** to enter the score. Still Playing checks again in 30 minutes. Game Delayed pauses automatic grading.",
        "⭐ After **/final**, use **/nominate** here with the game clock and play description to DM the commissioner.",
      ].join("\n")
    : [
        kind === "kickoff"
          ? "🔒 **Scheduled kickoff**"
          : `📺 **${kind} stream detected**`,
        teams,
        `🔒 Picks closed · ${m.displayLine} · ${Object.keys(m.picks).length} picks locked`,
        "Genesis will check Dynasty for the final. Use Report disconnect to pause grading and notify the commissioner.",
      ].join("\n");
  const response = await fetch(
    "https://discord.com/api/v10/channels/" + m.threadId + "/messages",
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nonce,
        enforce_nonce: true,
        content,
        allowed_mentions: { parse: [] },
        components: promptButtons(m),
      }),
    },
  );
  return response.ok;
}

export async function deliverGame(db: SupabaseClient, id: string) {
  // Claim delivery after committing the game. Only the winning writer can send.
  // A short lease lets another run recover a timeout using the same Discord nonce.
  let row = await readWagerRoom(db);
  const start = row?.season_data.genesisPicks?.matchups.find(
    (g) => g.id === id,
  );
  if (!row || !start?.watch || !thisWeek(row.season_data, start)) return;
  const lease = Date.now() + 90000;
  if ((start.watch.notice?.lease ?? 0) > Date.now()) return;
  await verifyThread(start);
  if (start.watch.notice) {
    const claimed = {
      ...start,
      watch: { ...start.watch, notice: { ...start.watch.notice, lease } },
    };
    if (!(await replace(db, row, patchMatch(row.season_data, claimed)))) return;
  }
  row = await readWagerRoom(db);
  const room = row?.season_data;
  const m = room?.genesisPicks?.matchups.find((g) => g.id === id);
  if (
    !room ||
    !m?.watch ||
    !thisWeek(room, m) ||
    m.threadId !== start.threadId ||
    m.status !== start.status ||
    m.watch.notice?.lease !== (start.watch.notice ? lease : undefined)
  )
    return;
  let synced = !m.watch.sync;
  let ids: Pick<
    NonNullable<SeasonData["genesisPicks"]>,
    | "leaderboardChannelId"
    | "leaderboardMessageId"
    | "bankrollLeaderboardMessageId"
  > = {};
  if (!synced) {
    const [buttons, summary, board] = await Promise.all([
      syncGenesisStarterButtons(genesisRoom, m),
      syncGenesisPickSummary(m, { createIfMissing: false }),
      syncGenesisLeaderboard(room),
    ]);
    const state = board.seasonData.genesisPicks!;
    ids = {
      leaderboardChannelId: state.leaderboardChannelId,
      leaderboardMessageId: state.leaderboardMessageId,
      bankrollLeaderboardMessageId: state.bankrollLeaderboardMessageId,
    };
    synced =
      (buttons.ok || buttons.skipped) && !summary.warning && !board.warning;
  }
  const sent = !m.watch.notice || (await post(room, m));
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await readWagerRoom(db);
    const ledger = current?.season_data.genesisPicks;
    const game = ledger?.matchups.find((g) => g.id === id);
    if (
      !current ||
      !ledger ||
      !game?.watch ||
      game.threadId !== m.threadId ||
      game.status !== m.status ||
      game.watch.notice?.lease !== m.watch.notice?.lease
    )
      return;
    const watch = { ...game.watch };
    if (sent) delete watch.notice;
    if (synced) delete watch.sync;
    const next = patchMatch(current.season_data, { ...game, watch });
    for (const key of Object.keys(ids) as (keyof typeof ids)[]) {
      if (ids[key] && ledger[key] === room.genesisPicks?.[key])
        next.genesisPicks![key] = ids[key];
    }
    if (await replace(db, current, next)) {
      if (!sent || !synced) throw Error("Retry Discord updates");
      return;
    }
  }
}
