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
}

async function retireUnusedApps() {
  const {discord}=await import("../lib/roleAnnouncements.ts");
  const {server,botId}=await import("../lib/discordActivity.ts");
  const g="guilds/"+server+"/";
  const self=await discord("users/@me");
  if(self.id!==botId) throw Error();
  const initial=await discord(g+"integrations");
  const members=await discord(g+"members?limit=1000");
  const names=["dyno","carl-bot","eazyautodelete","message scheduler"];
  for(const i of initial){
    if(names.includes(i.name.toLowerCase()) || names.includes(i.application?.name?.toLowerCase()))
      console.log("Genesis legacy "+JSON.stringify({name:i.name,id:i.id,app:i.application?.id,user:i.application?.bot?.id,type:i.type}));
  }
  const targets=[["746453621821931634","EazyAutodelete"],["810918366045798451","Message Scheduler"]];
  for(const [id,name] of targets){
    const member=members.find(m=>m.user.id===id&&m.user.bot&&m.user.username===name);
    const app=initial.find(i=>i.application?.id===id && i.type==="discord" && i.name===name);
    if(!member || !app || !/^\d{17,21}$/.test(app.id) || !(Date.parse(member.joined_at)<Date.parse("2026-12-31T23:35Z")) || (app.application.bot&&app.application.bot.id!==id)) {
      console.log("Genesis retirement held "+name);
      continue;
    }
    const result=await fetch("https://discord.com/api/v10/"+g+"integrations/"+app.id,{
      method:"DELETE", redirect:"error",signal:AbortSignal.timeout(8000),
      headers:{Authorization:"Bot "+process.env.DISCORD_BOT_TOKEN.trim(),"X-Audit-Log-Reason":encodeURIComponent("Commissioner requested retirement of "+name+" during Genesis Bot migration")}
    });
    console.log("Genesis retirement "+name+" HTTP "+result.status);
  }
  const after=await discord(g+"integrations");
  const roster=await discord(g+"members?limit=1000");
  if(roster.length===0 || roster.length>=1000)throw Error();
  for(const [id,name] of targets)console.log("Genesis retirement check "+JSON.stringify({name,installed:after.some(i=>i.application?.id===id),member:roster.some(m=>m.user.id===id)}));
}
if(memberRelease() && Date.now()<Date.parse("2027-01-01T00:02Z") && process.env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith("Retire unused EazyAutodelete and Message Scheduler"))
  await retireUnusedApps().catch(()=>console.warn("Genesis retirement incomplete"));
