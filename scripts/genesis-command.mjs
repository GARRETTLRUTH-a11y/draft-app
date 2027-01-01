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
  const {registerDesk}=await import("../lib/botRegistration.ts");
  await registerDesk(bot.guildId);
}

if(memberRelease() && process.env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith("Launch Genesis Bot commissioner desk")){
  try{
   const {adminDB}=await import("../lib/genesisStore.ts");
   const {genesisRoom}=await import("../lib/genesisRelease.ts");
   const {config,casebook}=await import("../lib/botStore.ts");
   const {snapshot}=await import("../lib/botWork.ts");
   const {latestRevision,readEdition}=await import("../lib/handbookStore.ts");
   const {readWagerRoom}=await import("../lib/wagerStore.ts");
   const {commissioner}=await import("../lib/joinNotification.ts");
   const db=adminDB();
   const room=(await readWagerRoom(db)).season_data;
   const cfg=await config(db);
   const {data}=await db.from("seasons").select("user_id").eq("id",genesisRoom).single();
   console.log("Genesis desk checks "+JSON.stringify({
    rules:(await readEdition(db,await latestRevision(db))).articles.length,
    ownerDM:!!(await commissioner(db,data.user_id).catch(()=>null)),
    historicalGames:room.genesisHistory?.games?.length,
    named:room.genesisHistory?.games?.filter(g=>g.gameType==="pvp"&&g.playerA&&g.playerB).length,
    settled:room.genesisPicks?.matchups?.filter(g=>g.status==="settled"&&g.settledAt).length,
    tickets:(await casebook(db)).tickets.length
   }));
   const sample=await snapshot(db,room,cfg.options);
   console.log("Genesis desk review "+JSON.stringify({games:sample.reviews.length,
     linked:sample.people.filter(p=>p.id).length,canNick:sample.people.filter(p=>p.canNick).length,
     roster:sample.people.length,briefing:sample.brief.length,headlines:sample.headlines.length}));
  }catch(e){console.log("Genesis desk checks unavailable "+e?.name)}
}
