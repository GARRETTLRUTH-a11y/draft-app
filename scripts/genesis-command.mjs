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

async function coverage() {
  const {server,botId}=await import("../lib/discordActivity.ts");
  const {discord}=await import("../lib/roleAnnouncements.ts");
  const g="guilds/"+server+"/";
  const [members,roles,channels,guild]=await Promise.all([g+"members?limit=1000",g+"roles",g+"channels","guilds/"+server].map(p=>discord(p)));
  const channel=channels.find(c=>c.id==="1461767056507666485"&&c.guild_id===server);
  if(!channel)throw Error();
  function permissions(m) {
    let p=roles.filter(r=>m.roles.includes(r.id)||r.id===server).reduce((b,r)=>b|BigInt(r.permissions),0n);
    const staff=!!(p&40n)||m.user.id===guild.owner_id;
    if(m.user.id===guild.owner_id || p&8n)p=~0n;
    else for (const group of [[server],m.roles,[m.user.id]]) {
      let allow=0n,deny=0n;
      for(const ow of channel.permission_overwrites)if(group.includes(ow.id)){
        allow |= BigInt(ow.allow);deny |= BigInt(ow.deny);
      }
      p=(p & ~deny)|allow;
    }
    return {staff,post:(p&3072n)===3072n,upload:!!(p&32768n),manage:!!(p&8192n),kick:!!(p&2n)}
  }
  const humans=members.filter(m=>!m.user.bot).map(permissions).filter(p=>!p.staff);
  const legacy=["155149108183695360","235148962103951360","746453621821931634","810918366045798451"];
  const found=members.filter(m=>legacy.includes(m.user.id)||m.user.id===botId);
  console.log("Genesis parity "+JSON.stringify({ordinary:humans.length,post:humans.filter(p=>p.post).length,upload:humans.filter(p=>p.post&&p.upload).length,apps:found.map(m=>[m.user.username,permissions(m)])}));
  return {discord,g,server,botId,members,roles,legacy};
}

async function retire(authorized) {
  const {discord,g,server,botId,members,roles,legacy}=await coverage();
  const me=members.find(m=>m.user.id===botId&&m.user.bot);
  if(!me||members.length>=1000||!(roles.some(r=>(me.roles.includes(r.id)||r.id===server)&&(BigInt(r.permissions)&10n)))){
    console.log("Genesis retirement requires Kick Members");
    return;
  }
  const integrations=await discord(g+"integrations");
  const map=[
    ["155149108183695360","Dyno","1390862188088135710","161660517914509312"],
    ["235148962103951360","Carl-bot","1390879861081378959","235148962103951360"],
    ["746453621821931634","EazyAutodelete","1461788895367925802","746453621821931634"],
    ["810918366045798451","Message Scheduler","1393075978586296340","810918366045798451"]
  ];
  const position=m=>Math.max(0,...roles.filter(r=>m.roles.includes(r.id)).map(r=>r.position));
  for(const [id,name,iid,aid] of map.filter(row=>authorized.includes(row[1]))){
    const member=members.find(m=>m.user.id===id&&m.user.bot&&m.user.username===name);
    const match=integrations.some(i=>i.id===iid&&i.type==="discord"&&i.application?.id===aid&&i.application?.bot?.id===id);
    if(!member||!match||position(me)<=position(member)||!(Date.parse(member.joined_at)<Date.parse("2026-12-31T23:35Z"))){
      console.log("Genesis retirement skipped "+name);
      continue;
    }
    const result=await fetch("https://discord.com/api/v10/"+g+"members/"+id,{
      method:"DELETE",redirect:"error",signal:AbortSignal.timeout(8000),
      headers:{Authorization:"Bot "+process.env.DISCORD_BOT_TOKEN.trim(),"X-Audit-Log-Reason":encodeURIComponent("Commissioner requested removal of "+name+" during Genesis Bot migration")}
    });
    console.log("Genesis retirement "+name+" HTTP "+result.status);
  }
  const after=await discord(g+"integrations");
  const roster=await discord(g+"members?limit=1000");
  if(!roster.some(m=>m.user.id===botId)||roster.length>=1000)throw Error();
  for(const [id,name,iid,aid] of map)
    console.log("Genesis retirement check "+JSON.stringify({name,installed:after.some(i=>i.application?.id===aid||i.id===iid),member:roster.some(m=>m.user.id===id)}));
}

if(memberRelease() && Date.now()<Date.parse("2027-01-01T00:04Z") && process.env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith("Complete Genesis migration and retire four verified bot accounts")){
  const {syncInvites}=await import("../lib/discordInvites.ts");
  const {journal}=await import("../lib/discordJournal.ts");
  const {adminDB}=await import("../lib/genesisStore.ts");
  const {gameDay}=await import("../lib/discordActivity.ts");
  const {state}=await journal(adminDB());
  const s=state.settings;
  const ready=[s.announce,s.join,s.leave,s.role,s.nick,s.avatar,s.ban,s.publicBan,s.edit,s.delete].every(x=>x===true)
     && s.channel===gameDay && state.banStatus==="audit" && state.people && state.warnings.length===0 && Date.now()-state.checked<480000;
  if(ready && await syncInvites()==="verified") {
    console.log("Genesis transition active, fresh and verified");
    await retire(["EazyAutodelete","Message Scheduler","Dyno","Carl-bot"]).catch(()=>console.warn("Genesis retirement incomplete"));
  } else console.log("Genesis retirement held for health review");
}
