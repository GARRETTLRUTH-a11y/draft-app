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

    const {default:sharp}=await import("sharp"), {createHash}=await import("node:crypto");
    const store=await privateImages(db);
    const existing=new Set(g.photos.map(p=>p.id)),queued=new Set();
    const sizesAI=new Set(["1024x1024","1536x1024","1024x1536","1792x1024","1024x1792","1024x768","768x1024","2048x2048","1536x1536","1280x1280","1024x1365","1365x1024","1344x768","768x1344","1024x1820","1820x1024","1152x896","896x1152","1024x1280","1280x1024","1024x576","576x1024","960x1280","1280x960","1024x683","683x1024"]);
    const jobs=new Set();
    const run=async job=>{while(jobs.size>=5)await Promise.race(jobs);const promise=job().catch(()=>{}).finally(()=>jobs.delete(promise));jobs.add(promise)};
    const examine=async (a,m,row)=>{
      const [mid,aid,x,y,tag,size]=row;
      if(!validPhoto(a,ch)||m.channel_id!==ch||mid!==m.id||aid!==a.id||m.author.bot||m.webhook_id)return;
      const plausible=tag||Math.abs(x*y-1572864)<8000||Math.abs(x*y-1048576)<4200||sizesAI.has(x+"x"+y)||x===y&&x>=512||x>=768&&y>=768&&x%64===0&&y%64===0;
      const png=/\.png$/i.test(a.filename);
      if(!plausible&&!png&&!/\.(jpe?g|webp)$/i.test(a.filename)){row[6]="other";return}
      const response=await fetch(a.url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(16000),headers:plausible?{}:{Range:"bytes=0-49151"}});
      if(!response.ok)return;
      let buf=Buffer.from(await response.arrayBuffer());
      const meta=buf.subarray(0,128000).toString("latin1");
      const proof=/trainedAlgorithmicMedia|OpenAI (?:Image|Media|C2PA|ChatGPT)|DALL-E|dall-e-3|ChatGPT Image|Stable Diffusion|Midjourney|Google Generative AI|AI-generated image|ComfyUI/i.test(meta);
      if(!proof&&!plausible){row[6]="other";return}
      if(response.status===206){
        const full=await fetch(a.url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
        if(!full.ok)return;
        buf=Buffer.from(await full.arrayBuffer());
      }
      if(buf.length!==size)return;
      const id=createHash("sha256").update(buf).digest("hex");
      if(existing.has(id)||queued.has(id)){row[6]="dupe";return}
      const evidence=proof?"meta":tag===2?"name":tag===1?"hint":"size";
      const image=sharp(buf,{limitInputPixels:48000000});
      const thumb=await image.rotate().resize(180,165,{fit:"inside",withoutEnlargement:true}).webp({quality:77}).toBuffer();
      const file="gallery/game-review/"+aid+".webp";
      const {error}=await store.upload(file,thumb,{contentType:"image/webp",upsert:false});
      if(error&&!["409","Duplicate"].includes(String(error.statusCode)))return;
      queued.add(id);row[6]=evidence;row[7]=id;
    };
    for(const r of s.images)if(r[7])queued.add(r[7]);

    const until=Date.now()+1550000;
    for(let i=0;!s.done&&Date.now()<until;i++){
      const rows=batch(await get(root+"?limit=100"+(s.before?"&before="+s.before:"")),ch,false);
      for(const m of rows){
        if(m.author.bot||m.webhook_id)continue;
        for(const a of m.attachments||[]){
          if(!validPhoto(a,ch)||/\.gif$/i.test(a.filename)||a.flags&8){s.skipped++;continue}
          const named=/chat[-_ ]?gpt|gemini[_ -]?generated|dall[-_ ]?e\b|midjourney|openai[_ -]?image|grok[_ -]?image|generated[_ -]?image|imagen[_ -]?\d|copilot[_ -]?image/i.test(a.filename);
          const hint=/\b(ai|chatgpt|gpt|grok|gemini|midjourney|dall.e|nano banana)\b/i.test(m.content||"");
          const row=[m.id,a.id,a.width,a.height,named?2:hint?1:0,a.size];s.images.push(row);await run(()=>examine(a,m,row));
        }
      }
      s.count+=rows.length;
      if(rows.length){s.before=rows.at(-1).id;s.oldest=rows.at(-1).timestamp.slice(0,10)}
      s.done=rows.length<100;
      if(i%60===59||s.done){await Promise.all(jobs);await save();console.log("GameArchive progress",s.count,s.images.length,s.oldest)}
    }
    await Promise.all(jobs);if(!s.done)await save();
    console.log("GameArchive evidence",JSON.stringify(s.images.reduce((out,r)=>{out[r[6]]=(out[r[6]]||0)+1;return out},{}))); const sizes={};for(const [,id,x,y] of s.images){const name=x+"x"+y;sizes[name]=(sizes[name]||0)+1}
    console.log("GameArchive report",JSON.stringify({channel:list[0].name,done:s.done,count:s.count,oldest:s.oldest,images:s.images.length,named:s.images.filter(a=>a[4]===2).length,hint:s.images.filter(a=>a[4]===1).length,common:Object.entries(sizes).sort((a,b)=>b[1]-a[1]).slice(0,18),auto:g.auto,gallery:g.photos.length}));

    const missed=s.images.filter(r=>!r[6]);
    if(s.done&&missed.length){
      let ids=new Map(missed.map(r=>[r[1],r]));
      for(const r of missed){
        if(Date.now()>until||!ids.has(r[1]))continue;
        const rows=batch(await get(root+"?limit=100&around="+r[0]),ch,false);
        ids.delete(r[1]);
        for(const m of rows)for(const a of m.attachments||[]){
          const row=a.id===r[1]?r:ids.get(a.id);
          if(!row)continue;
          ids.delete(a.id);
          await run(()=>examine(a,m,row));
        }
      }
      await Promise.all(jobs);await save();
      console.log("GameArchive final",JSON.stringify(s.images.reduce((out,r)=>{out[r[6]]=(out[r[6]]||0)+1;return out},{})));
    }

  }catch(e){console.log("GameArchive failed",/^(HTTP [0-9]+|guild|channel|rate|conflict)$/.test(e.message)?e.message:e.name)}
}
