// Reconcile only the verified production app after a successful build.
import { memberRelease } from "../lib/genesisRelease.ts";
import { checkBot } from "../lib/launchRoster.ts";
import { ensureRtaCommand, nominateCommand } from "../lib/rtaCommand.ts";

if (memberRelease()) {
  const bot = await checkBot();
  if (!bot?.endpoint || !bot.guildId) throw Error("Check Genesis routing");
  await ensureRtaCommand(
    bot.guildId,
    process.env.DISCORD_APPLICATION_ID.trim(),
    process.env.DISCORD_BOT_TOKEN.trim(),
  );
  console.log("Genesis member /rta verified");
  await ensureRtaCommand(
    bot.guildId,
    process.env.DISCORD_APPLICATION_ID.trim(),
    process.env.DISCORD_BOT_TOKEN.trim(),
    fetch, nominateCommand,
  );
  console.log("Genesis member /nominate verified");
  try {
    const { preserveHistory } = await import("./history-preserve.mjs");
    await preserveHistory(bot.guildId);
  } catch(e){ console.log("HistoryAudit unavailable",/^(?:Discord \d+|Archive check [a-z0-9 ]+)$/i.test(e.message)?e.message:e.name); }
  try {
    const { welcome } = await import("./history-welcome.mjs");
    await welcome(bot.guildId);
  } catch(e){ console.log("HistoryAudit prompt failed",/^(?:Discord \d+|Archive check [a-z0-9 ]+)$/i.test(e.message)?e.message:e.name); }
}
