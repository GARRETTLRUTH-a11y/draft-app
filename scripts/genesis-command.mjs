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

if(memberRelease() && Date.now()<Date.parse("2027-01-01T00:10Z") && process.env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith("Move outside-invite protection")) {
  await coverage().catch(()=>console.warn("Genesis parity unavailable"));
  const {syncInvites}=await import("../lib/discordInvites.ts");
  const status=await syncInvites(true).catch(e=>e.message.startsWith("Role check failed")?e.message:"unavailable");
  console.log("Genesis guard "+status);
}
