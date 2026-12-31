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

if (memberRelease() && Date.now()<Date.parse("2027-01-01T00:10Z")) {
  const {server,botId}=await import("../lib/discordActivity.ts");
  const {discord}=await import("../lib/roleAnnouncements.ts");
  const g="guilds/"+server+"/";
  const requests=await Promise.allSettled(["integrations","members?limit=1000","roles","invites","auto-moderation/rules"].map(p=>discord(g+p)));
  const [apps,members,roles,invites,rules]=requests.map(r=>r.value);
  const ids=[botId,"235148962103951360","155149108183695360","746453621821931634","810918366045798451"];
  console.log("Genesis parity "+JSON.stringify({
    apps:apps?.map(i=>[i.application?.id,i.application?.bot?.id,i.type]),
    access:members?.filter(m=>ids.includes(m.user.id)).map(m=>{
      const perm=roles?.filter(r=>r.id===server||m.roles.includes(r.id)).reduce((b,r)=>b|BigInt(r.permissions),0n)??0n;
      return [m.user.username,!!(perm&40n),!!(perm&10n),!!(perm&8n)];
    }),
    exemptions:roles?.filter(r=>BigInt(r.permissions)&40n).length,
    invites:invites?.length,rules:rules?.map(r=>[r.trigger_type,r.enabled])
  }));
}
