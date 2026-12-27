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
    const {adminDB}=await import("../lib/genesisStore.ts");
    const {readGallery}=await import("../lib/galleryStore.ts");
    const {value:g}=await readGallery(adminDB());
    if(g.guild!==bot.guildId)throw Error();
    const clean=s=>(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
    const match=s=>clean(s).includes("bigredtobigpurp");
    const get=async path=>{
      const r=await fetch("https://discord.com/api/v10/"+path,{headers:{Authorization:"Bot "+process.env.DISCORD_BOT_TOKEN.trim()},redirect:"error",signal:AbortSignal.timeout(7000)});
      if(!r.ok)throw Error("Discord "+r.status);return r.json()
    };
    const channels=await get("guilds/"+g.guild+"/channels");
    const threads=await get("guilds/"+g.guild+"/threads/active");
    const candidates=[...channels,...threads.threads].filter(c=>match(c.name));
    const author=s=>clean(s).includes("bigred")||clean(s).includes("bigpurp");
    console.log("HistoryAudit contributors",JSON.stringify([...new Set(g.photos.filter(p=>author(p.author)).map(p=>p.author))].map(a=>[a,g.photos.filter(p=>p.author===a).length])), "captionMatches",g.photos.filter(p=>match(p.caption)).length,"channels",JSON.stringify(candidates.map(c=>[c.name,c.type,c.id])));
    for(const c of [{id:g.channel},...candidates.filter(c=>[0,5,11].includes(c.type))]){
      let msgs=[];
      for(let i=0;i<8;i++){
        const page=await get("channels/"+c.id+"/messages?limit=100"+(i?"&before="+msgs.at(-1).id:""));
        msgs.push(...page);if(page.length<100)break;
      }
      const selected=msgs.filter(m=>match(m.content)||m.attachments.some(a=>match(a.filename))||match(m.author.global_name)||match(m.author.username));
      console.log("HistoryAudit matches",c.id,msgs.length,msgs.flatMap(m=>m.attachments).length,selected.length,JSON.stringify(selected.slice(0,8).map(m=>[m.id,match(m.content),m.attachments.filter(a=>match(a.filename)).length,match(m.author.global_name),g.photos.filter(p=>p.message===m.id).map(p=>[p.author,p.status])])))
    }
  } catch(e){ console.log("HistoryAudit unavailable",/^(?:Discord \d+|Archive check [a-z0-9 ]+)$/i.test(e.message)?e.message:e.name); }
}
