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
    const photos=g.photos.filter(p=>p.sourceBatch==="gameday-20261227");
    if(!s.done||s.count!==106072||photos.length!==432)throw Error("cleanup");
    console.log("GameArchive counts",JSON.stringify(photos.reduce((out,p)=>{out[p.evidence]=(out[p.evidence]||0)+1;return out},{})),new Set(photos.map(p=>p.author)).size);
    const store=await privateImages(db);
    const paths=s.images.filter(r=>r[7]&&/^\d{16,21}$/.test(r[1])).map(r=>"gallery/game-review/"+r[1]+".webp");
    if(paths.length!==596)throw Error("count");
    for(let i=0;i<paths.length;i+=100){
      const res=await store.remove(paths.slice(i,i+100));
      if(res.error)throw Error("temp");
    }
    const indices=Array.from({length:version},(_,i)=>key+"/"+String(i+1).padStart(12,"0")+".json");
    const removed=await db.storage.from("genesis-league-desk").remove(indices);
    console.log("GameArchive temp cleanup",paths.length,!removed.error);

  }catch(e){console.log("GameArchive failed",/^(HTTP [0-9]+|guild|channel|rate|conflict)$/.test(e.message)?e.message:e.name)}
}
