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
  const {registerDesk}=await import("../lib/botRegistration.ts");
  await registerDesk(bot.guildId);
}

if (memberRelease() && process.env.VERCEL_GIT_COMMIT_MESSAGE?.trim() === "Send Genesis Dynasty New Year greeting once (2027)" && Date.now() < Date.parse("2027-01-01T08:00:00Z")) {
  const {gameDay, server, botId} = await import("../lib/discordActivity.ts");
  const headers = {Authorization: "Bot "+process.env.DISCORD_BOT_TOKEN.trim(), "Content-Type":"application/json"};
  const base = "https://discord.com/api/v10/channels/"+gameDay;
  const request = async (path, init={}) => {
    const r=await fetch(base+path,{headers,redirect:"error",signal:AbortSignal.timeout(10000),...init});
    if (!r.ok) throw Error("Discord "+r.status);
    return r.json();
  };
  try {
    const channel=await request("");
    if(channel.guild_id!==server || !channel.name.includes("gameday-chat") || process.env.DISCORD_APPLICATION_ID.trim()!==botId) throw Error("Channel check");
    const title="🏆 Happy New Year, Genesis Dynasty! 🎆";
    const prior=(await request("/messages?limit=100")).find(m=>m.author.id===botId && m.embeds?.[0]?.title===title);
    const sent=prior || await request("/messages",{method:"POST",body:JSON.stringify({
      nonce:"genesis-new-year-2027",enforce_nonce:true,allowed_mentions:{parse:[]},
      embeds:[{title,color:0xf2cb69,description:"To every coach who played a late kickoff, posted a highlight, or kept this chat laughing in 2026, thank you. You’re what makes this league special.\n\nHere’s to more Saturday-night thrillers, recruiting steals, and rematches we’ve been talking about all offseason. May your five-stars sign, your kicker come through, and your controller survive the fourth quarter. 😂\n\nWishing you and your families a happy, healthy 2027. **Who’s bringing home the next trophy?** 🏈",footer:{text:"Genesis Bot • 2027"}}]
    })});
    const saved=await request("/messages/"+sent.id);
    if(saved.author.id===botId && saved.channel_id===gameDay && saved.embeds[0]?.title===title) console.log("NY confirmed "+saved.id);
  }catch(e){console.log("NY delivery check",e.message.slice(0,40))}
}
