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

  try{
    const {adminDB,append,latest}=await import("../lib/genesisStore.ts");
    const {privateImages,readGallery,writeGallery,photoKey}=await import("../lib/galleryStore.ts");
    const {validPhoto,batch}=await import("../lib/gallerySync.ts");
    const db=adminDB(), guild=bot.guildId;
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    async function get(path){
      for(let i=0;i<5;i++){
        const r=await fetch("https://discord.com/api/v10/"+path,{headers:{Authorization:"Bot "+process.env.DISCORD_BOT_TOKEN.trim()},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
        if(r.status===429){await wait(Math.max(500,Number(r.headers.get("retry-after")||1)*1000));continue}
        if(!r.ok)throw Error("HTTP "+r.status);
        const data=await r.json();
        if(r.headers.get("x-ratelimit-remaining")==="0")await wait(Number(r.headers.get("x-ratelimit-reset-after")||1)*1000+100);
        return data;
      }
      throw Error("rate");
    }
    const {value:g}=await readGallery(db);
    if(!g||guild!==g.guild||guild!=="1261783195687452712")throw Error("guild");
    const list=(await get("guilds/"+guild+"/channels")).filter(c=>c.type===0&&/^gameday(chat)?$/.test(c.name.toLowerCase().replace(/[^a-z0-9]/g,"")));
    if(list.length!==1)throw Error("channel");
    const ch=list[0].id,root="channels/"+ch+"/messages",key="media/game-day-scan/"+ch;
    let {value:s,version}=await latest(db,key);
    s??={count:0,images:[],done:false,skipped:0};
    const save=async()=>{if(!await append(db,key,version,s))throw Error("conflict");version++};

    const until=Date.now()+210000;
    for(let i=0;!s.done&&Date.now()<until;i++){
      const rows=batch(await get(root+"?limit=100"+(s.before?"&before="+s.before:"")),ch,false);
      for(const m of rows){
        if(m.author.bot||m.webhook_id)continue;
        for(const a of m.attachments||[]){
          if(!validPhoto(a,ch)||/\.gif$/i.test(a.filename)||a.flags&8){s.skipped++;continue}
          const named=/chat[-_ ]?gpt|gemini[_ -]?generated|dall[-_ ]?e\b|midjourney|openai[_ -]?image|grok[_ -]?image|generated[_ -]?image|imagen[_ -]?\d|copilot[_ -]?image/i.test(a.filename);
          const hint=/\b(ai|chatgpt|gpt|grok|gemini|midjourney|dall.e|nano banana)\b/i.test(m.content||"");
          s.images.push([m.id,a.id,a.width,a.height,named?2:hint?1:0,a.size]);
        }
      }
      s.count+=rows.length;
      if(rows.length){s.before=rows.at(-1).id;s.oldest=rows.at(-1).timestamp.slice(0,10)}
      s.done=rows.length<100;
      if(i%40===39||s.done){await save();console.log("GameArchive progress",s.count,s.images.length,s.oldest)}
    }
    if(!s.done)await save();
    const sizes={};for(const [,id,x,y] of s.images){const name=x+"x"+y;sizes[name]=(sizes[name]||0)+1}
    console.log("GameArchive report",JSON.stringify({channel:list[0].name,done:s.done,count:s.count,oldest:s.oldest,images:s.images.length,named:s.images.filter(a=>a[4]===2).length,hint:s.images.filter(a=>a[4]===1).length,common:Object.entries(sizes).sort((a,b)=>b[1]-a[1]).slice(0,18),auto:g.auto,gallery:g.photos.length}));

  }catch(e){console.log("GameArchive failed",/^(HTTP [0-9]+|guild|channel|rate|conflict)$/.test(e.message)?e.message:e.name)}
}
