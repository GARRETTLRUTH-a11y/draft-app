// Reconcile only the verified production app after a successful build.
import { memberRelease } from "../lib/genesisRelease.ts";
import { checkBot } from "../lib/launchRoster.ts";
import { ensureRtaCommand } from "../lib/rtaCommand.ts";

if (memberRelease()) {
  const bot = await checkBot();
  if (!bot?.endpoint || !bot.guildId) throw Error("Check Genesis routing");
  await ensureRtaCommand(
    bot.guildId,
    process.env.DISCORD_APPLICATION_ID.trim(),
    process.env.DISCORD_BOT_TOKEN.trim(),
  );
  console.log("Genesis member /rta verified");
}

// One-time commissioner-authorized Week 3 notation. Only append to the
// existing verified settlement, with a compare-and-swap on the room.
if (memberRelease()) {
  const { createClient } = await import("@supabase/supabase-js");
  const { readWagerRoom, replace } = await import("../lib/wagerStore.ts");
  const { techRuling } = await import("../lib/techRuling.ts");
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  for (let n = 0; n < 3; n++) {
    const row = await readWagerRoom(db);
    if (!row) throw Error("Could not verify prior settlement");
    const check = techRuling(row.season_data);
    if (!check.next) {
      console.log(
        "Genesis ruling",
        check.status,
        check.kind || check.state || check.count,
      );
      break;
    }
    if (!(await replace(db, row, check.next))) continue;
    const saved = await readWagerRoom(db);
    const result = saved && techRuling(saved.season_data);
    console.log("Genesis ruling", check.status, result?.status, result?.kind);
    break;
  }
}
