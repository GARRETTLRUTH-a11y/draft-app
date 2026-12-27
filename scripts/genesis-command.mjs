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
    const {resolveIdentity}=await import("../lib/coachAccess.ts");
    const {genesisRoom}=await import("../lib/genesisRelease.ts");
    const {createHash}=await import("node:crypto");
    const db=adminDB(), desk=await loadDesk(db);
    const {data:people}=await db.from("season_participants").select("user_id,player_name").eq("season_id",genesisRoom);
    async function verify(kind,row,pattern){
      const id=row.source.split("/").at(-1);
      const {data}=await db.storage.from("genesis-history-originals").download("messages/"+id+".json");
      const m=JSON.parse(await data.text());
      if(m.id!==id||row.id!=="discord-"+id||!row.source.startsWith("https://discord.com/channels/"+bot.guildId+"/"))throw Error();
      const discord=m.author.id;
      const matches=[];
      for(const person of people.filter(p=>pattern.test(p.player_name))){
        const {data:{user}}=await db.auth.admin.getUserById(person.user_id);
        if(user?.id!==person.user_id)continue;
        if((await resolveIdentity(db,genesisRoom,user)).discord===discord)matches.push(user.id);
      }
      if(matches.length!==1){console.log("SectionVerify",kind,"unmatched");return;}
      const key=genesisRoom+"/history/"+matches[0];
      const digest=s=>createHash("sha256").update(s).digest("hex");
      console.log("SectionVerify",kind,digest(key),digest(key+"/"+discord));
    }
    await verify("hall",desk.published.find(r=>r.kind==="hall"&&r.body.includes("Former Champions")&&r.source),/^jimmy/i);
    await verify("season",desk.published.find(r=>r.kind==="season"&&r.author==="TeddysDad"&&r.body.includes("Genesis 27 Dynasty")&&r.source),/^teddy/i);
  }catch{console.log("SectionVerify unavailable");}
}
