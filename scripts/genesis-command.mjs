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
    const {loadDesk,saveDesk}=await import("../lib/historyDeskStore.ts");
    const {content}=await import("./history-import.mjs");
    const db=adminDB(), desk=await loadDesk(db);
    const rows=desk.published.filter(r=>r.kind==="season"&&r.source);
    const names=new Map();
    let changed=0, total=0, fallback=0;
    for(const row of rows){
      const id=row.source.split("/").at(-1);
      if(!/^\d{16,21}$/.test(id)||row.id!=="discord-"+id)throw Error("source");
      const {data}=await db.storage.from("genesis-history-originals").download("messages/"+id+".json");
      if(!data)throw Error("unavailable");
      const m=JSON.parse(await data.text());
      if(m.id!==id||row.source!=="https://discord.com/channels/"+bot.guildId+"/"+m.channel_id+"/"+id)throw Error("mismatch");
      const body=content(m,"season")||"See the attached record.";
      const refs=[...m.content.matchAll(/<@!?(\d+)>/g)].map(x=>x[1]);
      console.log("SeasonCheck layout",JSON.stringify([row.body.length,refs.length,row.photos?.length,row.body.split("\n").filter(Boolean).slice(0,14).map(s=>s.replace(/[\p{L}]+/gu,"x").slice(0,42))]));
      if(!/@coach\b/i.test(row.body+row.title))continue;
      if(body!==row.body||refs.length!==(body.match(/@coach\b/g)||[]).length)throw Error("edited");
      for(const uid of new Set(refs)){
        if(names.has(uid))continue;
        const u=m.mentions.find(a=>a.id===uid);
        if(!u)throw Error("identity");
        const response=await fetch("https://discord.com/api/v10/guilds/"+bot.guildId+"/members/"+uid,{headers:{Authorization:"Bot "+process.env.DISCORD_BOT_TOKEN.trim()},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)});
        const member=response.ok?await response.json():null;
        const nick=member?.user?.id===uid?member.nick:null;
        if(!nick)fallback++;
        const label=(nick||u.global_name||u.username||"").replace(/<a?:\w+:\d+>/g,"").trim();
        if(!label||label.toLowerCase()==="coach")throw Error("name");
        names.set(uid,"@"+label);
      }
      const fix=s=>{let n=0;return s.replace(/@coach\b/g,()=>names.get(refs[n++]));};
      for(const item of [row,...desk.requests.filter(q=>q.id===row.id&&q.body===body)]){
        item.body=fix(item.body);
        item.title=fix(item.title).slice(0,150);
        item.coachLabels=[...new Set(refs.map(uid=>names.get(uid)))];
      }
      changed++;total+=refs.length;
    }
    if(changed){desk.version++;await saveDesk(db,desk);}
    const saved=(await loadDesk(db)).published.filter(r=>r.kind==="season");
    console.log("SeasonCheck saved",JSON.stringify({entries:saved.length,changed,total,coaches:names.size,fallback,remaining:saved.filter(r=>/@coach\b/i.test(r.title+" "+r.body)).length}));
  }catch(e){console.log("SeasonCheck failed",["source","unavailable","mismatch","edited","identity","name"].includes(e.message)?e.message:e.name)}
}
