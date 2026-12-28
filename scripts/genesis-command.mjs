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

    const {default:sharp}=await import("sharp"),{createHash}=await import("node:crypto");
    const store=await privateImages(db);
    if(!s.done||s.images.length!==3374||s.images.filter(r=>r[7]).length!==596)throw Error("source");
    const excluded=new Set([12,27,77,133,178,210,263,264,283,285,303,368,372,373,398,479,596,638,649,652,665,682,776,855,859,884,892,907,908,967,1063,1077,1129,1207,1311,1336,1387,1422,1485,1489,1506,1508,1534,1544,1628,1630,1633,1641,1645,1656,1677,1701,1706,1721,1747,1749,1774,1775,1849,1859,1921,1922,1924,2005,2016,2057,2076,2162,2239,2247,2267,2276,2289,2322,2330,2356,2513,2515,2521,2559,2625,2635,2644,2646,2647,2680,2728,2737,2743,2809,2860,2954,2978,2981,3032,3045,3110,3121,3123,3152,3238,3266,3284,318,540,805,1098,1647,1693,1923,2122,2441,2681,2986,3050,3064,3081,3013,3103,2949,3066,2648,3071,3021,1070,2355]);
    const selected=s.images.map((r,i)=>r[7]&&!excluded.has(i)?i:-1).filter(i=>i>=0);
    console.log("GameArchive selected",selected.length);
    const skipped=[],failed=[],added=[],fingerprints=[];
    const fingerprint=async buf=>sharp(buf,{limitInputPixels:48000000}).rotate().resize(20,20,{fit:"fill"}).removeAlpha().toColourspace("srgb").raw().toBuffer();
    async function put(key,b){
      const {error}=await store.upload(key,b,{contentType:"image/webp",upsert:false});
      if(error&&!["409","Duplicate"].includes(String(error.statusCode)))throw Error("copy");
    }
    const match=(a,b)=>{
      if(a.length!==b.length)return false;
      let sum=0;
      for(let j=0;j<b.length;j++){sum+=Math.abs(a[j]-b[j]);if(sum>4*b.length)return false;}
      return true;
    };
    for(let i=0;i<g.photos.length;i+=8)await Promise.all(g.photos.slice(i,i+8).map(async p=>{
      const {data}=await store.download(photoKey(p.id));
      if(data)fingerprints.push(await fingerprint(Buffer.from(await data.arrayBuffer())));
    }));
    console.log("GameArchive compared",fingerprints.length,g.photos.length);
    const prepared=[];
    async function stage(i,m,a){
      const [mid,aid,x,y,tag,size,why,id]=s.images[i];
      if(!id||m.id!==mid||a.id!==aid||!validPhoto(a,ch)||m.channel_id!==ch||m.author.bot||m.webhook_id||m.flags&64)throw Error("source");
      const response=await fetch(a.url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error("fetch");
      const buf=Buffer.from(await response.arrayBuffer());
      if(buf.length>25000000||createHash("sha256").update(buf).digest("hex")!==id)throw Error("changed");
      const fp=await fingerprint(buf);
      if(g.photos.some(p=>p.id===id)||fingerprints.some(x=>match(x,fp))){skipped.push(i);return}
      fingerprints.push(fp);
      const {data,info}=await sharp(buf,{limitInputPixels:48000000}).rotate().resize(3200,3200,{fit:"inside",withoutEnlargement:true}).webp({quality:93}).toBuffer({resolveWithObject:true});
      const tile=await sharp(data).resize(600,960,{fit:"inside",withoutEnlargement:true}).webp({quality:81}).toBuffer();
      await Promise.all([put(photoKey(id,true),data),put(photoKey(id),tile)]);
      const author=(m.author.global_name||m.author.username||"Genesis").slice(0,72);
      const photo={id,author,caption:"From #gameday-chat",message:m.id,date:m.timestamp,width:info.width,height:info.height,category:"Game day",team:"",season:"",status:"pending",sourceBatch:"gameday-20261227",originChannel:ch,evidence:why==="meta"?"metadata":why==="name"?"filename":"visual"};
      prepared.push({photo,i});
    }
    const todo=new Map(selected.map(i=>[s.images[i][1],i]));
    const jobs=new Set();
    for(const i of selected){
      const [mid,aid]=s.images[i];if(!todo.has(aid))continue;
      const rows=batch(await get(root+"?around="+mid+"&limit=100"),ch,false);
      for(const m of rows)for(const a of m.attachments||[]){
        const j=todo.get(a.id);if(j===undefined)continue;
        todo.delete(a.id);
        while(jobs.size>=4)await Promise.race(jobs);
        const task=stage(j,m,a).catch(()=>failed.push(j)).finally(()=>jobs.delete(task));jobs.add(task);
        if(todo.size%100===0)console.log("GameArchive remaining",todo.size);
      }
      if(todo.has(aid)){failed.push(i);todo.delete(aid)}
    }
    await Promise.all(jobs);
    const fresh=await readGallery(db);
    if(fresh.value.guild!==guild)throw Error("guild");
    for(const {photo,i} of prepared){
      if(fresh.value.photos.some(p=>p.id===photo.id)){skipped.push(i);continue}
      fresh.value.photos.push(photo);added.push(i)
    }
    if(added.length&&!(await writeGallery(db,fresh.version,fresh.value)))throw Error("conflict");
    const verified=(await readGallery(db)).value;
    const imported=verified.photos.filter(p=>p.sourceBatch==="gameday-20261227");
    let checked=0;
    for(let i=0;i<imported.length;i+=5)await Promise.all(imported.slice(i,i+5).map(async p=>{
      const files=await Promise.all([true,false].map(full=>store.download(photoKey(p.id,full))));
      if(files.every(x=>x.data?.size>0))checked++;
    }));
    console.log("GameArchive verified",JSON.stringify({total:verified.photos.length,added:added.length,imported:imported.length,checked,skipped:skipped.length,failed}));

  }catch(e){console.log("GameArchive failed",/^(HTTP [0-9]+|guild|channel|rate|conflict)$/.test(e.message)?e.message:e.name)}
}
