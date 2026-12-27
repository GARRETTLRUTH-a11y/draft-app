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
    const {loadDesk}=await import("../lib/historyDeskStore.ts");
    const {historyChannel}=await import("../lib/historySubmission.ts");
    const guild=bot.guildId, channel=historyChannel.id;
    if(guild!==historyChannel.guild) throw Error("guild");
    const db=adminDB(), desk=await loadDesk(db);
    async function call(path, body){
      const res=await fetch("https://discord.com/api/v10"+path,{
        method:body?"PATCH":"GET",headers:{Authorization:"Bot "+process.env.DISCORD_BOT_TOKEN.trim(),"Content-Type":"application/json"},
        cache:"no-store", redirect:"error",signal:AbortSignal.timeout(9000),
        ...(body?{body:JSON.stringify(body)}:{})
      });
      if(!res.ok)throw Error("Discord "+res.status);
      return res.json();
    }
    const base="/channels/"+channel, info=await call(base);
    if(info.guild_id!==guild||info.name!=="history-submissions"||info.type!==0)throw Error("channel");
    async function manager(row,pattern,role){
      const id=row?.source?.split("/").at(-1);
      if(!id||row.id!=="discord-"+id||!row.source.startsWith("https://discord.com/channels/"+guild+"/"))throw Error(role+" source");
      const {data}=await db.storage.from("genesis-history-originals").download("messages/"+id+".json");
      if(!data)throw Error(role+" original");
      const m=JSON.parse(await data.text());
      const uid=m.author?.id;
      if(m.id!==id||!/^\d{16,21}$/.test(uid))throw Error(role+" identity");
      const member=await call("/guilds/"+guild+"/members/"+uid);
      if(member.user?.id!==uid||member.user.bot||![member.nick,member.user.global_name,member.user.username,m.author.global_name,m.author.username].some(n=>n&&pattern.test(n)))throw Error(role+" name");
      return uid;
    }
    const jimmy=await manager(desk.published.find(r=>r.kind==="hall"&&r.body.includes("Former Champions")&&r.source),/^jimmy\b/i,"Jimmy");
    const teddy=await manager(desk.published.find(r=>r.kind==="season"&&r.author==="TeddysDad"&&r.body.includes("Genesis 27 Dynasty")&&r.source),/^teddysdad\b/i,"Teddy");
    if(jimmy===teddy)throw Error("same");
    const controls=m=>m.author.id===process.env.DISCORD_APPLICATION_ID.trim()&&m.channel_id===channel&&["season","hall","graveyard"].every((k,i)=>m.components?.[0]?.components?.[i]?.custom_id==="history:"+k);
    const matches=(await call(base+"/messages?limit=50")).filter(controls);
    if(matches.length!==1)throw Error("prompt");
    const msg=matches[0], path=base+"/messages/"+msg.id;
    const credit="**Thanks to our history managers**\n🏆 <@"+jimmy+"> manages **CFB Hall of Fame**\n📖 <@"+teddy+"> manages **Season Summary**";
    const anchor="**Read the archives**";
    if(!msg.content.includes(credit)){
      if(!msg.content.includes(anchor)||msg.content.includes("history managers")||msg.content.includes("<@"))throw Error("format");
      await call(path,{content:msg.content.replace(anchor,credit+"\n\n"+anchor),allowed_mentions:{parse:[],users:[jimmy,teddy]}});
    }
    const saved=await call(path);
    if(!controls(saved)||!saved.content.includes(credit)||![jimmy,teddy].every(uid=>saved.mentions.some(u=>u.id===uid)))throw Error("verify");
    console.log("ManagerCredit confirmed", "https://discord.com/channels/"+guild+"/"+channel+"/"+saved.id);
  }catch(e){console.log("ManagerCredit failed",String(e.message).slice(0,65));}
}
