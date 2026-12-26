import {
  syncGenesisStarterButtons,
  syncGenesisPickSummary,
  syncGenesisLeaderboard,
} from "@/lib/genesisPicks";
import { verifyThread } from "@/lib/pvpStream";

import { audit } from "./opsJournal";
import { genesisRoom } from "./genesisRelease";
import { syncTitles } from "./pvpTitleSync";
import type { SeasonData, GenesisPickMatchup as Game } from "./season";
import { snowflake } from "./pvpStream";
async function closeKickoff(game: Game) {
  const id = game.kickoffProposal?.messageId ?? game.kickoffScheduleMessageId;
  if (
    game.status !== "voided" ||
    !snowflake(id) ||
    id === game.starterMessageId
  )
    return;
  const res = await fetch(
    "https://discord.com/api/v10/channels/" + game.threadId + "/messages/" + id,
    {
      method: "PATCH",
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        content: "Kickoff closed · Commissioner ruling · Bets voided",
        components: [],
        allowed_mentions: { parse: [] },
      }),
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    },
  );
  if (!res.ok && res.status !== 404) throw Error("Kickoff update pending");
}
export async function syncRuling(
  room: SeasonData,
  next: SeasonData,
  game: Game,
) {
  let warning = "";
  try {
    await verifyThread(game);
    const [buttons, summary, titles] = await Promise.all([
      syncGenesisStarterButtons(genesisRoom, game),
      syncGenesisPickSummary(game, { createIfMissing: false }),
      syncTitles(next, game.id),
      closeKickoff(game),
    ]);
    if (!buttons.ok || summary.warning || titles.pending)
      warning = "Check the Discord thread for the latest status.";
    if (
      game.status === "settled" &&
      room.genesisPicks?.matchups.find((m) => m.id === game.id)?.status !==
        "settled"
    ) {
      const board = await syncGenesisLeaderboard(next);
      if (board.warning) warning = "Discord leaderboard update pending.";
    }
  } catch {
    warning = "Discord update could not be verified.";
  }
  await audit(
    next,
    game.awayTeam +
      " at " +
      game.homeTeam +
      " · ruling " +
      game.ruling?.kind +
      (warning ? " · " + warning : ""),
    !!warning,
  );
  return warning;
}
