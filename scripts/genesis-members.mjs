import {iconSupport,roleIcon} from "../lib/schoolRoles.ts";
import {directory as roleDirectory,lookup,roleWarnings} from "../lib/teamRoles.ts";
import {CFB_TEAMS} from "../lib/cfbTeams.ts";
import {readDiscord} from "../lib/pvpStream.ts";
import {eligibleSchools} from "../lib/onboardingTeams.ts";
import {checkDailyGallery} from "../lib/galleryDaily.ts";
import {syncGallery} from "../lib/gallerySync.ts";
import {discoverWeekChannels} from "../lib/discordWeekChannels.ts";
import {waitingForAdvance} from "../lib/postAdvance.ts";
import {prepareWeek} from "../lib/weekPrep.ts";
import {promptStatus} from "../lib/rtaPrompt.ts";
import {weekNumber,ReviewError} from "../lib/dynasty.ts";
import {generateWarWeek} from "../lib/warWeekly.ts";
import {bindWarOwner} from "../lib/warOwner.ts";
import {prepareVault} from "../lib/genesisStore.ts";
import { importHistory,preserveFiles } from "./history-import.mjs";
import { boardMessage, selectBoard } from "../lib/rtaBoard.ts";
import {loadDesk,signPhotos,signFiles} from "../lib/historyDeskStore.ts";
import {visible} from "../lib/historyDesk.ts";
import { provisionCoachUploads, prepareUploads, verifyUploads } from "../lib/coachUploads.ts";
import { coachBucket } from "../lib/coachDeparture.ts";
import { initializeBook } from "../lib/handbookStore.ts";
import { writeFile } from "node:fs/promises";
import { checkInBoard, editCheckIn } from "../lib/commissionerRta.ts";
import { liveDirectory } from "../lib/coachDirectory.ts";
import { checkFeeds } from "./check-feeds.mjs";
// This check does not target the preview data store or write to the league.
// A future member release must pass independently on the production build.
import { createClient } from "@supabase/supabase-js";
import { releaseIssues, genesisRoom } from "../lib/genesisRelease.ts";
import {
  checkBot,
  launchRoster,
  memberRosterChecks,
} from "../lib/launchRoster.ts";
import { compareWeek } from "../lib/launchReview.ts";
import { rosterLinkStatus, rosterLinks } from "../lib/coachAccess.ts";
import { loadBoard } from "../lib/roomDraft.ts";
import { thisWeek } from "../lib/playerWeek.ts";
import { blank } from "../lib/roomPreview.ts";

export async function verifyMembers(env) {
  const errors = releaseIssues(env);
  if (errors.length) throw Error(errors.join(". "));
  const admin = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: row, error } = await admin
    .from("seasons")
    .select("season_data,user_id")
    .eq("id", genesisRoom)
    .single();
  if (error || !row?.season_data || !row.user_id)
    throw Error("Original season unavailable");
  const room = row.season_data;
  await prepareVault(admin); console.log("Genesis private desk verified");
  // Read-only after the one-time channel migration. Never publish on deploy.
  await importHistory(admin,env,["graveyard"]);
  if (await provisionCoachUploads(admin)) {
    // On first provisioning only, test the signed client upload and read path
    // with a disposable 2px fixture. Never create a roster or archive record.
    const sharp = (await import("sharp")).default;
    const bytes = await sharp({create:{width:2,height:2,channels:3,background:"#101113"}}).jpeg().toBuffer();
    const key = "0-" + Date.now();
    const [ticket] = await prepareUploads(admin,key,["jpg"]);
    const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      {auth:{persistSession:false,autoRefreshToken:false}});
    try {
      const {error} = await client.storage.from(coachBucket).uploadToSignedUrl(
        ticket.path,ticket.token,new Blob([bytes],{type:"image/jpeg"}),{cacheControl:"0"});
      if (error) throw Error("Coach test upload failed");
      await verifyUploads(admin,key,[ticket.path]);
    } finally {
      const {error} = await admin.storage.from(coachBucket).remove([ticket.path]);
      if (error) throw Error("Coach test cleanup failed");
    }
    console.log("Genesis signed coach upload and cleanup verified");
  }
  console.log("Genesis private coach uploads verified");
  const archive=await loadDesk(admin);
  console.log("Genesis archive Coach Graveyard",archive.requests.filter(x=>x.kind==="graveyard" && x.status==="pending").length,"pending",archive.published.filter(x=>x.kind==="graveyard").length,"published");
  const ownerView=visible(archive,{owner:true,id:"review",name:""});
  const memberView=visible(archive,{owner:false,id:"review",name:""});
  if(memberView.queue.length||memberView.stories.length!==archive.published.length)throw Error("Archive review isolation failed");
  await preserveFiles(admin,env,archive.requests).catch(()=>console.warn("Genesis archive file copy deferred"));
  await signPhotos(admin,ownerView);
  await signFiles(admin,ownerView);
  console.log("Genesis archive private files",Object.values(ownerView.files||{}).flat().length,"linked");
  console.log("Genesis archive verified",ownerView.queue.filter(r=>r.status==="pending").length,"pending",memberView.stories.length,"published",Object.keys(ownerView.images).length,"private photos");
  console.log("Genesis archive imports",...["season","hall","graveyard"].map(kind=>[kind,archive.requests.filter(x=>x.kind===kind && x.source).length]),"missing attachments",archive.requests.reduce((n,x)=>n+Math.max(0,(x.missing||0)-(ownerView.files?.[x.source?.split("/").at(-1)]?.length||0)),0));
  const handbook=await initializeBook(admin,env.GENESIS_RULEBOOK_PDF_GZIP);
  await writeFile("lib/rule-index.json",JSON.stringify(handbook));
  console.log("Rulebook verified in private storage",handbook.revision,handbook.articles.length,"entries",new Set(handbook.articles.map(r=>r.section)).size,"sections");
  // Verify the weekly data shape against a detached copy. Never persist test edits.
  const sample = structuredClone(room);
  const detached = checkInBoard(sample, "dry-run");
  const eligible = detached.room.players.filter(player => {
    const input = { version:detached.version, year:sample.seasonYear, stage:sample.currentWeek,
      team:player.team, player:player.id, field:"ready", enabled:true };
    return editCheckIn(sample, detached.version, input) ||
      editCheckIn(sample, detached.version, {...input,enabled:false});
  });
  console.log("Genesis RTA dry run",eligible.length,"editable teams");
  const directory = await liveDirectory(admin,room).catch(()=>null);
  if(directory) console.log("Genesis member contacts", JSON.stringify({count:directory.rows.length,missing:directory.rows.filter(x=>!x.tag).map(x=>x.team),linked:directory.rows.filter(x=>x.discord).length,reachable:directory.rows.filter(x=>x.tag||x.discord||x.dynastyName).length}));
  else console.warn("Genesis member contacts unavailable");
  const snap = await checkFeeds(room, env).catch(() => console.warn("Genesis member reports unavailable"));
  if (snap?.standings) try {
    const schools = eligibleSchools(room,snap,3.5,Number(env.GENESIS_LEAGUE_ID));
    console.log("Genesis onboarding check",JSON.stringify({
      total:snap.standings.data.length,
      stars:[...new Set(snap.standings.data.map(s=>s.prestige_stars))].sort().slice(0,15),
      eligible:schools.length,
      byPvPs:schools.reduce((a,s)=>{const n=s.pvps.length;a[n]=(a[n]||0)+1;return a},{}),
      thisWeek:schools.filter(s=>s.pvps.some(g=>g.current)).length,
      mapped:schools.filter(s=>room.discordTeamRoleIds?.[s.name]).length,
      named:!!snap.league.data.name
    }));
  } catch { console.warn("Genesis onboarding check waiting for sync"); }
  // Read-only check for a current bot-owned weekly board or a legacy prompt.
  try {
    const channel = env.DISCORD_CHANNEL_ID.trim();
    const messages = await readDiscord("/channels/"+channel+"/messages?limit=100");
    const existing = selectBoard(messages,room,env.DISCORD_APPLICATION_ID.trim(),channel);
    console.log("Genesis RTA board check", JSON.stringify({
      current: !!existing, live: !!existing?.content?.includes("**RTA · "),
      oldEmbed: !!existing?.embeds?.length, length: boardMessage(room).content.length,
    }));
  } catch { console.warn("Genesis RTA channel read deferred"); }
  const [bot, links, board, week] = await Promise.all([
    checkBot(env),
    rosterLinks(admin, genesisRoom, room),
    loadBoard(admin, row.user_id, room),
    compareWeek({
      room,
      league: Number(env.GENESIS_LEAGUE_ID),
      apiKey: env.DYNASTY_API_KEY.trim(),
    }),
  ]);
  if (bot?.guildId) {
    // Read-only diagnostics. Do not touch Discord membership during a build.
    try {
      const botId=env.DISCORD_APPLICATION_ID.trim(), path="/guilds/"+bot.guildId;
      const [roles,self]=await Promise.all([readDiscord(path+"/roles"),readDiscord(path+"/members/"+botId)]);
      const d=roleDirectory(bot.guildId,roles,self,botId);
      const icons=await iconSupport(bot.guildId).catch(()=>null);
      const sampleIcon=await roleIcon("Baylor").catch(()=>null);
      console.log("Genesis school role artwork",JSON.stringify({icons,transparentPNG:!!sampleIcon}));
      const count=teams=>teams.reduce((result,t)=>{
        const key=lookup(room,t,d).issue??"ready";
        result[key]=(result[key]||0)+1;
        return result;
      },{});
      const live=roles.filter(r=>Object.values(room.discordTeamRoleIds??{}).includes(r.id));
      console.log("Genesis team role readiness", JSON.stringify({manage:d.manage,bot:self.user.username,review:room.players.filter(p=>p.team&&lookup(room,p.team,d).issue==="protected").map(p=>[p.team,lookup(room,p.team,d).detail]),warnings:[...new Set(live.flatMap(r=>roleWarnings(r,d)))],lower:live.filter(r=>r.position<d.top).length,linked:links.filter(l=>l.source==="Bot link").length,active:count(room.players.map(p=>p.team).filter(Boolean)),schools:count(CFB_TEAMS.map(t=>t.name)),events:(room.coachEvents||[]).length}));
    } catch {console.warn("Genesis team role readiness unavailable");}
    const routes=await discoverWeekChannels(bot.guildId,env.DISCORD_BOT_TOKEN).catch(()=>({advance:null,weekly:null}));
    console.log("Genesis Discord routes", JSON.stringify({
      advance:!!routes.advance,weekly:!!routes.weekly,
      configured:routes.advance===env.DISCORD_CHANNEL_ID.trim()?"advance-time":routes.weekly===env.DISCORD_CHANNEL_ID.trim()?"weekly-preview":"other"
    }));
  }
  const { rows } = launchRoster(
    room,
    blank(room.seasonYear, room.currentWeek),
    links,
    bot,
    null,
  );
  if (!bot?.endpoint || rows.some((r) => r.mapping !== "Original room"))
    errors.push("Check the existing Discord app, endpoint and team roles");
  const roster = memberRosterChecks(rows);
  const audit = rosterLinkStatus(room,links);
  console.log("Genesis member account coverage", JSON.stringify({
    total:audit.length,bot:roster.direct,
    discordSignIn:audit.filter(r=>r.source==="Discord sign-in").map(r=>r.team),
    websiteOnly:audit.filter(r=>r.source==="Season only").map(r=>r.team),
    needsReview:audit.filter(r=>r.source.startsWith("Check")).map(r=>r.team)
  }));
  if (roster.invalid || links.length !== room.players.length)
    errors.push(
      "Check original season memberships and unique account mappings",
    );
  console.log(
    "Genesis member roster",
    JSON.stringify({
      coaches: rows.length,
      direct: roster.direct,
      needsLink: roster.needsLink.length,
      verified: !roster.invalid,
      aligned: week.aligned,
      fresh: week.fresh,
      week: week.room,
      game: week.dynasty,
      ratings: week.ratingCount,
      changed: week.changed,
      bot: !!bot?.endpoint,
      draft: board.source,
    }),
  );
  // A console advance legitimately puts Dynasty one stage ahead of the room.
  // Run the actual planner without a save or send callback before release.
  let transitionVerified = false;
  if (snap) {
    try {
      const stage = weekNumber(snap.league.data.season_text, room.seasonYear) + 1;
      const prompt = await promptStatus(genesisRoom,{
        seasonYear:room.seasonYear,currentWeek:stage,
        periodLabel:stage===room.currentWeek?room.periodLabel:null
      },bot);
      const pending = waitingForAdvance(room,snap,Number(env.GENESIS_LEAGUE_ID));
      if (pending) console.log("Genesis advance probe next",JSON.stringify({pvp:pending.matchups.length,missing:pending.missing.length,issues:pending.issues}));
      const {data,stage:planned}=prepareWeek({room,league:Number(env.GENESIS_LEAGUE_ID),snap,bot,prompt});
      transitionVerified=week.nextWeek && data.move && planned===room.currentWeek+1 &&
        data.label===week.dynasty && data.year===room.seasonYear && week.syncedAt===data.syncedAt;
      console.log("Genesis advance probe", JSON.stringify({
        from:data.from,to:data.label,move:data.move,checkIn:data.check.include,
        alreadyPosted:data.check.seen,canPrompt:data.check.canPrompt,
        lines:data.count,pvp:data.games.length,finals:data.games.filter(g=>g.state?.startsWith("Final")).length,
        blockers:data.blockers.map(b=>b.split(" · ")[1]||b.split(" for ")[0]),previousPending:data.previous?.pending.length
      }));
    } catch (e) {
      console.warn("Genesis advance probe failed",e instanceof ReviewError?e.message:e.name);
    }
  }
  const games = (room.genesisPicks?.matchups || []).filter((m) =>
    thisWeek(room, m),
  );
  console.log(
    "Genesis member PvP",
    JSON.stringify({
      messageContent: !!bot?.messageContent,
      open: games.filter((m) => m.status === "open").length,
      locked: games.filter((m) => m.status === "locked").length,
      scheduled: games.filter(
        (m) => m.status === "open" && m.scheduledKickoffAt,
      ).length,
      pendingFinals: games.filter(
        (m) => m.status === "locked" && !m.resultPromptSentAt,
      ).length,
      ...(bot && !bot.messageContent
        ? {
            botSettings:
              "https://discord.com/developers/applications/" +
              env.DISCORD_APPLICATION_ID.trim() +
              "/bot",
          }
        : {}),
    }),
  );
  if (board.source !== "Original draft")
    errors.push("Review the original draft");
  if (!week.verified || (!week.aligned && !transitionVerified) || !week.fresh)
    errors.push("Refresh Dynasty and align the original room");
  if (errors.length) throw Error(errors.join(". "));
  await bindWarOwner(admin, row.user_id);
  console.log("Genesis private board owner verified");
  // Gallery data stays in private storage. Never include photos or captions in the build.
  const gallery=await syncGallery(55,50000).catch(e=>({deferred:true,reason:/^Discord \d+$/.test(e.message)?e.message:"storage or source"}));
  console.log("Genesis image archive",JSON.stringify(gallery||{configured:false}));
  const daily=await checkDailyGallery(admin).catch(()=>({ready:false}));
  console.log("Genesis daily gallery check",JSON.stringify(daily));
  // Seed this week's original plan once. Only aggregate feed coverage reaches build logs.
  const report = await generateWarWeek().catch(()=>null);
  console.log("Genesis weekly board check", JSON.stringify(report || {saved:false}));
  console.log(
    "Genesis member checks passed",
    week.room,
    rows.length,
    "coaches",
  );
}
