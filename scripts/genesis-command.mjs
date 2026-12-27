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
    const {writeGallery,privateImages,photoKey}=await import("../lib/galleryStore.ts");
    const {copy,isPhoto,validPhoto}=await import("../lib/gallerySync.ts");
    const channel="1459034686226436140", author="Big Red 🔴", title="Big-red-to-big-purp";
    const src=await get("channels/"+channel);
    if(src.guild_id!==g.guild||src.name!==title.toLowerCase()||!g.photos.some(p=>p.author===author))throw Error();
    const rows=await get("channels/"+channel+"/messages?limit=100");
    if(rows.length!==53||rows.some(m=>m.channel_id!==channel))throw Error();
    const files=rows.flatMap(m=>m.attachments.map(a=>({m,a})));
    const images=files.filter(({a})=>isPhoto(a));
    console.log("HistoryAudit BigRed source",images.length,JSON.stringify(files.filter(({a})=>!isPhoto(a)).map(({a})=>a.content_type)),images.filter(({a})=>!validPhoto(a,channel)).length);
    const db=adminDB(),store=await privateImages(db);
    const incoming=[];
    const queue=[...images];
    let failures=0;
    async function worker(){
      while(queue.length){
        const {m,a}=queue.shift();
        if(!validPhoto(a,channel))continue;
        const staging={photos:[],auto:true};
        try{
          await copy(store,staging,{...m,author:{global_name:author,username:author},content:title},a);
          const photo=staging.photos[0];
          if(!photo) throw Error();
          incoming.push(photo);
        }catch(e){failures++;console.log("HistoryAudit skipped",a.content_type,a.size,e.name)}
      }
    }
    await Promise.all([worker(),worker(),worker()]);
    const unique=new Map(incoming.map(p=>[p.id,p]));
    const {value:current,version}=await readGallery(db);
    if(current.guild!==g.guild||current.channel!==g.channel)throw Error();
    const existing=new Set(current.photos.map(p=>p.id));
    const add=[...unique.values()].filter(p=>!existing.has(p.id));
    console.log("HistoryAudit BigRed processed",incoming.length,unique.size,add.length,failures,"existing",JSON.stringify(current.photos.filter(p=>unique.has(p.id)).map(p=>[p.author===author,p.status]).slice(0,10)));
    if(add.length){
      current.photos.push(...add);
      if(!await writeGallery(db,version,current))throw Error("Conflict");
    }
    const saved=(await readGallery(db)).value;
    const members=saved.photos.filter(p=>p.author===author&&p.status==="published");
    const added=members.filter(p=>unique.has(p.id));
    const paths=added.flatMap(p=>[photoKey(p.id,true),photoKey(p.id)]);
    let verified=0;
    for(let i=0;i<paths.length;i+=80){
      const signed=await store.createSignedUrls(paths.slice(i,i+80),600);
      verified+=signed.data?.filter(item=>item.signedUrl&&!item.error).length||0;
    }
    console.log("HistoryAudit BigRed published",added.length,"total",members.length,"signed",verified);

  } catch(e){ console.log("HistoryAudit unavailable",/^(?:Discord \d+|Archive check [a-z0-9 ]+)$/i.test(e.message)?e.message:e.name); }
}
