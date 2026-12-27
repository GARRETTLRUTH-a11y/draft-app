import {weeklyStability,previousStability} from "./readStability";
import { graphic } from "./weekArt";
import { checkBot } from "./launchRoster";
import { weekChannels } from "./discordWeekChannels";
import { ReviewError } from "./dynasty";

type Channel = { guild_id: string; id: string; type: number; name: string };
type Message = {
  id: string;
  channel_id: string;
  author: { id: string; bot?: boolean };
  content: string;
  embeds?: {
    title?: string;
    description?: string;
    fields?: { name: string; value: string }[];
  }[];
  attachments?: unknown[];
  pinned?: boolean;
  type: number;
  webhook_id?: string;
  edited_timestamp?: string | null;
  reactions?: { count: number }[];
};
async function discord<T>(
  path: string,
  method = "GET",
  retries = 4,
): Promise<T> {
  const r = await fetch("https://discord.com/api/v10" + path, {
    method,
    headers: { Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim() },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (r.status === 429 && retries > 0) {
    const retry = Number(
      r.headers.get("retry-after") ?? (await r.json()).retry_after,
    );
    if (Number.isFinite(retry) && retry >= 0 && retry <= 15) {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.ceil(retry * 1000) + 250),
      );
      return discord<T>(path, method, retries - 1);
    }
  }
  if (!r.ok)
    throw new ReviewError(
      "Discord could not verify the weekly channel (" + r.status + ").",
    );
  return r.status === 204 ? (undefined as T) : r.json();
}
const preview = (m: Message) =>
  [
    m.content,
    ...(m.embeds ?? []).flatMap((e) => [
      e.title,
      e.description,
      ...(e.fields ?? []).flatMap((f) => [f.name, f.value]),
    ]),
  ]
    .filter(Boolean)
    .join("\n");
export async function weeklyChannels() {
  const bot = await checkBot();
  if (!bot?.guildId) throw new ReviewError("Unable to verify the Genesis bot.");
  const guild = bot.guildId,
    app = process.env.DISCORD_APPLICATION_ID!.trim();
  const channels = (
    await discord<Channel[]>("/guilds/" + guild + "/channels")
  ).map((c) => ({ ...c, guild_id: c.guild_id ?? guild }));
  const { weekly } = weekChannels(guild, channels);
  if (!weekly || weekly === process.env.DISCORD_CHANNEL_ID?.trim())
    throw new ReviewError("Check the weekly preview destination.");
  const rankings = channels.filter(
    (c) =>
      c.guild_id === guild &&
      [0, 5].includes(c.type) &&
      c.name.toLowerCase().replace(/[^a-z]/g, "") === "weeklyrankings",
  );
  const messages = async (id: string) =>
    (
      await discord<Message[]>("/channels/" + id + "/messages?limit=100")
    ).filter((m) => m.channel_id === id);
  const own = (m: Message) =>
    m.author.id === app && m.author.bot && !m.webhook_id;
  const recent = async () => (await messages(weekly)).filter(own);
  const link = "https://discord.com/channels/" + guild + "/";
  return {
    weekly,
    link,
    recent,
    rankings,
    messages,
    guild,
    roleFormatter: bot.weeklyRoles,
  };
}
export async function inspectWeekly() {
  const { weekly, link, recent, rankings, messages } = await weeklyChannels();
  const [posts, examples] = await Promise.all([
    recent(),
    rankings.length === 1 ? messages(rankings[0].id).catch(() => []) : [],
  ]);
  return {
    url: link + weekly,
    previous: posts.slice(0, 30).map((m) => ({
      id: m.id,
      title: preview(m).split("\n")[0],
      size: m.content.length,
      reactions: m.reactions?.reduce((n, r) => n + r.count, 0) ?? 0,
    })),
    guide: examples
      .map(preview)
      .filter((t) => t.length > 80)
      .slice(0, 8)
      .reverse(),
    guideUrl: rankings.length === 1 ? link + rankings[0].id : null,
  };
}

import { createHash } from "node:crypto";
import {
  editionPosts,
  pendingCleanup,
  type ArchivedEdition,
} from "./editionMatch";
import { vault, adminDB, prepareVault, append, latest } from "./genesisStore";
import { sendIssue } from "./sendIssue";
import { magazine } from "./magazine";
import { marks } from "./weekMarks";
import { stripIndex } from "./weekIndex";
import { connectDynasty, snapshotFrom } from "./readDynasty";
import { buildNews } from "./newsroom";
import { readWeeklyAwards } from "./weeklyAwards";
import { recruitingFrom } from "./readRecruiting";
import { buildCenter } from "./recruiting";
import { cached } from "./memberReports";
import { sportsCenterEdition } from "./sportsCenterCard";
import type { SeasonData } from "./season";
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export async function replaceWeekly(room: SeasonData, revision?: string) {
  const league = Number(process.env.GENESIS_LEAGUE_ID);
  const [source, { weekly, link, recent, roleFormatter, guild }] =
    await Promise.all([
      connectDynasty(league, process.env.DYNASTY_API_KEY!.trim()),
      weeklyChannels(),
    ]);
  const store = adminDB();
  const messages = await recent();
  // Only normalize edits that exactly match a verified in-place layout.
  const cover = messages.find(m=>m.content.startsWith("# Week "+(room.currentWeek-1)+" preview · "+room.seasonYear+"\n"));
  const layout=cover ? (await latest<LayoutPlan>(store,"weekly-layout/"+weekly+"/"+cover.id)).value : null;
  const normalized=(ms:Message[])=>ms.map(m=> {
    const index=layout?.old.findIndex(p=>p.id===m.id)??-1;
    return index>=0&&layout?.parts[index]===m.content&&!m.attachments?.length ? {...m,edited_timestamp:null}:m;
  })
  const posts=normalized(messages);
  const folder = "weekly-editions/" + weekly;
  const archive = await store.storage.from(vault).list(folder, {
    sortBy: { column: "name", order: "desc" },
    limit: 1,
  });
  const first = archive.data?.[0]?.name;
  if (first && /^\d{16,21}$/.test(first)) {
    const { value } = await latest<ArchivedEdition>(
      store,
      folder + "/" + first,
    );
    const season = room.seasonYear,
      week = room.currentWeek - 1;
    const app = process.env.DISCORD_APPLICATION_ID!.trim();
    const pending =
      value &&
      value.old[0]?.id === first &&
      pendingCleanup(posts, value, app, weekly, season, week);
    if (value && pending) {
      const { fresh, remaining } = pending;
      const digest = hash([
        "cleanup",
        value,
        remaining,
        fresh.map((m) => m.id),
      ]);
      const url = link + weekly;
      const tags = roleFormatter?.(room);
      const review = {
        url,
        week,
        season,
        revision: digest,
        unchanged: false,
        boxes: 0,
        graphics: 0,
        cleanup: true,
        old: remaining,
        parts: tags ? value.parts.map(tags.display) : value.parts,
      };
      if (revision === undefined) return review;
      if (revision !== digest)
        throw new ReviewError("Posts changed. Review again.");
      for (const m of remaining)
        await discord("/channels/" + weekly + "/messages/" + m.id, "DELETE");
      const final = await recent();
      if (
        final.some((m) => value.old.some((o) => o.id === m.id)) ||
        !fresh.every((m) =>
          final.some((f) => f.id === m.id && f.content === m.content),
        )
      )
        throw new ReviewError("Verify the final messages in Discord.");
      return {
        ...review,
        receipt: {
          url: url + "/" + fresh[0].id,
          posted: fresh.length,
          removed: value.old.length,
        },
      };
    }
  }
  const [snap, center] = await Promise.all([
    snapshotFrom(source, true),
    recruitingFrom({ ...source, calendar: () => source.calendar(true) }).then(
      (raw) => buildCenter(raw, room, league),
    ),
  ]);
  const news = buildNews(room, snap, league);
  const { season, week } = news;
  if (
    !news.fresh ||
    season !== room.seasonYear ||
    week < 1 ||
    week + 1 !== room.currentWeek ||
    !center.fresh ||
    center.version !== news.version ||
    center.season !== season
  )
    throw new ReviewError(
      "Verify the current week and refresh the Dynasty feed.",
    );
  const eligible = (ms: Message[]) =>
    editionPosts(
      ms,
      process.env.DISCORD_APPLICATION_ID!.trim(),
      weekly,
      season,
      week,
    );
  const old = eligible(posts);
  if (!old.length)
    throw new ReviewError(
      "No single unedited preview and recap pair without reactions was found for Week " +
        week +
        ". Check the channel first.",
    );
  const awards = await readWeeklyAwards(
    source,
    snap,
    room,
    league,
    center,
    week - 1,
    cached,
  );
  const edition = sportsCenterEdition(news, awards, center);
  if (!edition) throw new ReviewError("No verified recap available.");
  const tags = roleFormatter?.(room);
  const issue = magazine(
    news,
    room,
    center,
    awards,
    edition.card,
    tags?.mention ?? ((s) => s),
    await marks(room).catch(() => ({})),
    "", await weeklyStability(source,snap.standings),
  );
  const parts = issue.posts;
  if (
    parts.length > 40 ||
    parts.length + old.length > 95 ||
    parts.some((t) => !t.trim() || t.length > 2000)
  )
    throw new ReviewError("Check the preview length.");
  const digest = hash([weekly, old, parts, issue.art]);
  const url = link + weekly;
  const unchanged = hash(parts) === hash(old.map((m) => stripIndex(m.content)));
  const review = {
    url,
    old: tags
      ? old.map((m) => ({ ...m, content: tags.display(m.content) }))
      : old,
    parts: tags ? parts.map(tags.display) : parts,
    week,
    season,
    revision: digest,
    unchanged,
    graphics: Object.keys(issue.art).length,
    cleanup: false,
    boxes: awards.gameStars?.filter((g) => g.flow?.length).length ?? 0,
  };
  if (revision === undefined) {
    for (const item of Object.values(issue.art)) await graphic(item);
    return review;
  }
  if (unchanged || digest !== revision)
    throw new ReviewError(
      "The preview is unchanged or the feed changed. Review again.",
    );
  // A unique private archive is also the reservation for this batch. Concurrent
  // submissions cannot both send. Verify the backup before touching Discord.
  const db = adminDB(),
    path = "weekly-editions/" + weekly + "/" + old[0].id;
  await prepareVault(db);
  if (!(await append(db, path, 0, { weekly, old, parts })))
    throw new ReviewError(
      "Already reserved or backup failed. Verify the channel before retrying.",
    );
  const backup = await latest<{
    weekly: string;
    old: typeof old;
    parts: string[];
  }>(db, path);
  if (hash(backup.value) !== hash({ weekly, old, parts }))
    throw new ReviewError(
      "Could not verify the original backup. No posts changed.",
    );
  const delivered = await sendIssue(
    weekly,
    guild,
    issue,
    (i) => hash([digest, i]).slice(0, 24),
    true,
  );
  const originals = new Set(old.map((p) => p.id));
  const live = await recent();
  const fresh = live
    .filter((m) => BigInt(m.id) > BigInt(old.at(-1)!.id))
    .reverse();
  if (
    hash(fresh.map((m) => m.content)) !== hash(delivered) ||
    fresh.some((m) => m.attachments?.length) ||
    hash(eligible(normalized(live.filter((m) => originals.has(m.id))))) !== hash(old)
  )
    throw new ReviewError(
      "Could not verify the replacement or originals. The originals were kept.",
    );
  for (const m of old)
    await discord("/channels/" + weekly + "/messages/" + m.id, "DELETE");
  const final = await recent();
  if (
    final.some((m) => originals.has(m.id)) ||
    !fresh.every((m) =>
      final.some((f) => f.id === m.id && f.content === m.content),
    )
  )
    throw new ReviewError("Verify the final messages in Discord.");
  return {
    ...review,
    receipt: {
      url: url + "/" + fresh[0].id,
      posted: fresh.length,
      removed: old.length,
    },
  };
}

import { editWeeklyPost } from "./sendIssue";
import { png, storePhotos, type Photos } from "./newsImages";
import { reformatRecaps } from "./recapLayout";
import { imageName } from "./weekIndex";
type LayoutPlan = {
  old: { id: string; content: string }[];
  parts: string[];
  images: Photos;
};
export async function restyleWeekly(room: SeasonData) {
  const { weekly, link, recent } = await weeklyChannels();
  const app = process.env.DISCORD_APPLICATION_ID!.trim();
  const season = room.seasonYear,
    week = room.currentWeek - 1;
  const live = await recent();
  const covers = live.filter(
    (m) =>
      m.content.startsWith("# Week " + week + " preview · " + season + "\n") &&
      m.content.includes("**Jump to**"),
  );
  if (covers.length !== 1)
    throw new ReviewError("Check the active weekly edition.");
  const db = adminDB(),
    path = "weekly-layout/" + weekly + "/" + covers[0].id;
  await prepareVault(db);
  let plan = (await latest<LayoutPlan>(db, path)).value;
  if (!plan) {
    const old = editionPosts(
      live.map((m) => ({
        ...m,
        reactions: [],
        thread: undefined,
        pinned: false,
      })),
      app,
      weekly,
      season,
      week,
    );
    if (!old.length)
      throw new ReviewError("Cannot verify the original weekly edition.");
    const images: Photos = {};
    const parts = reformatRecaps(old.map((m) => m.content));
    await Promise.all(
      old.map(async ({ id }, i) => {
        const file = live.find((m) => m.id === id)?.attachments?.[0] as
          { url: string; filename: string } | undefined;
        if (!file) return;
        if (
          file.filename !== imageName(i) ||
          !file.url.startsWith(
            "https://cdn.discordapp.com/attachments/" + weekly + "/",
          )
        )
          throw new ReviewError("Check the original images.");
        const r = await fetch(file.url, {
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          cache: "no-store",
        });
        if (!r.ok)
          throw new ReviewError(
            "Cannot save original images. Posts unchanged.",
          );
        images[i] = png(await r.arrayBuffer());
      }),
    );
    if (!Object.keys(images).length)
      throw new ReviewError("No Discord graphics to remove.");
    const draft = { old, parts, images };
    if (!(await append(db, path, 0, draft)))
      throw new ReviewError("Layout already reserved. Check the edition.");
    plan = (await latest<LayoutPlan>(db, path)).value;
    if (!plan || hash(plan) !== hash(draft))
      throw new ReviewError("Cannot verify layout backup.");
  }
  const { old, parts, images } = plan;
  await storePhotos(weekly, parts, images);
  const current = await recent();
  const changes = old
    .map(({ id, content }, i) => {
      const m = current.find((m) => m.id === id);
      if (
        !m ||
        m.type !== 0 ||
        (m.content !== content && m.content !== parts[i]) ||
        m.attachments?.some(
          (a) =>
            (a as { filename: string }).filename !== imageName(i) || !images[i],
        )
      )
        throw new ReviewError("Edition changed. Check the weekly preview.");
      return m.content !== parts[i] || m.attachments?.length ? i : -1;
    })
    .filter((i) => i >= 0);
  for (const i of changes) await editWeeklyPost(weekly, old[i].id, parts[i]);
  const final = await recent();
  if (
    !old.every(({ id }, i) =>
      final.some(
        (m) => m.id === id && m.content === parts[i] && !m.attachments?.length,
      ),
    )
  )
    throw new ReviewError("Verify the edited edition before trying again.");
  return {
    url: link + weekly + "/" + old[0].id,
    updated: changes.length,
    total: old.length,
    images: Object.keys(images).length,
  };
}


import {resumeIssue} from "./resumeIssue";
import {publishedWeek} from "./weeklyMirror";

export async function checkJobData() {
 const source=await connectDynasty(Number(process.env.GENESIS_LEAGUE_ID),process.env.DYNASTY_API_KEY!.trim());
 const {api,league}=source;
 const audit = async () => {
   const [cal, periods] = await Promise.all([source.calendar(true),api.listPeriods()]);
   const now = cal.league.data.current_period;
   if(!now || periods.league_id!==league.league_id) return "No current period.";
   const year=now.season;
   const week=weekNumber(now.season_text,year);
   if(week===null || week<1) return "No previous regular season week.";
   const [before,after]=await Promise.all([week-1,week].map(async n=>{
     const matches=periods.data.map(cal.period).filter(p=>p.season===year && weekNumber(p.season_text,year)===n);
     if(matches.length!==1)throw Error("ambiguous period");
     const id=matches[0].id;
     const response=await api.listSchoolGrades({period:String(id)});
     const p=response.period;
     const label="Week "+n+" requested "+id+", returned "+p.id+" ("+p.season+" "+p.season_text+", first seen "+p.first_seen_at+")";
     const valid=response.league_id===league.league_id && p.id===id && p.season===year &&
       weekNumber(cal.label(p.season_text),year)===n && response.data_version===periods.data_version;
     return {label,valid,response};
   }));
   const info=before.label+" · "+after.label+". ";
   if(!before.valid || !after.valid || before.response.period.id===after.response.period.id ||
     after.response.period.id!==now.id) return info+"Period or sync mismatch. Comparison skipped.";
   const summaries=after.response.data.flatMap(g=>{
     const prior=before.response.data.find(x=>x.grade===g.grade);
     if(!prior || g.grade==="Conference Prestige") return [];
     const rows=new Map(prior.rows.map(r=>[r.team_key,r]));
     const pairs=g.rows.flatMap(r=>{
       const old=rows.get(r.team_key);
       return r.team_key!=null && old ? [{old,r}] : [];
     });
     const ranks=pairs.filter(({old,r})=>r.rank!==old.rank).length;
     const letters=pairs.filter(({old,r})=>r.letter!==old.letter).length;
     const changed=pairs.filter(({old,r})=>r.letter!==old.letter || r.rank!==old.rank).length;
     if(g.grade.toLowerCase()==="coach stability")
       return [g.grade+" ("+prior.changes+" → "+g.changes+"): "+prior.rows.length+" vs "+g.rows.length+
         " rows, "+new Set(pairs.map(({r})=>r.team_key)).size+" matched schools, "+ranks+" rank changes, "+letters+" letter changes."];
     return changed?[g.grade+" "+changed+"/"+pairs.length]:[];
   });
   return info+"Changes by grade · "+summaries.join(" · ");
 };
 const report=audit().catch(()=>"Weekly comparison unavailable.");
 const period="current";
 const feeds=await Promise.all([league,api.listMembers({period}),api.listStandings({period}),api.listTeamStats({period}),api.listSchoolGrades().catch(()=>null)]);
 const keys=new Set<string>();
 for(const feed of feeds) JSON.stringify(feed?.data,(k,v)=>{
   if(/coach|approval|job|security|contract|carousel|hot.?seat/i.test(k))keys.add(k);
   if(typeof v==="string" && /^(coach stability|coach prestige|job security|coach approval|approval rating|hot seat)$/i.test(v))keys.add(v);
   return v;
 });
 return {coverage:(await report)+" | Dynasty API · "+feeds[2].data.length+" standings rows · "+(feeds[4]?.data.length??0)+" school grades · Coach and job fields found — "+([...keys].sort().join(", ")||"none")};
}

export async function completeWeekly(room:SeasonData, revision?:string){
  const league = Number(process.env.GENESIS_LEAGUE_ID);
  const [source, { weekly, link, recent, roleFormatter, guild }] =
    await Promise.all([
      connectDynasty(league, process.env.DYNASTY_API_KEY!.trim()),
      weeklyChannels(),
    ]);
  const [snap, center] = await Promise.all([
    snapshotFrom(source, true),
    recruitingFrom({ ...source, calendar: () => source.calendar(true) }).then(
      (raw) => buildCenter(raw, room, league),
    ),
  ]);
  const news = buildNews(room, snap, league);
  const { season, week } = news;
  if (
    !news.fresh ||
    season !== room.seasonYear ||
    week < 1 ||
    week + 1 !== room.currentWeek ||
    !center.fresh ||
    center.version !== news.version ||
    center.season !== season
  )
    throw new ReviewError(
      "Verify the current week and refresh the Dynasty feed.",
    );
  const awards = await readWeeklyAwards(
    source,
    snap,
    room,
    league,
    center,
    week - 1,
    cached,
  );
  const edition = sportsCenterEdition(news, awards, center);
  if (!edition) throw new ReviewError("No verified recap available.");
  const tags = roleFormatter?.(room);
  const issue = magazine(
    news,
    room,
    center,
    awards,
    edition.card,
    tags?.mention ?? ((s) => s),
    await marks(room).catch(() => ({})),
    "", await weeklyStability(source,snap.standings),
  );

 const app=process.env.DISCORD_APPLICATION_ID!.trim();
 const title="# Week "+week+" preview · "+season+"\n";
 const current=async()=>{
   const all=await recent();
   const starts=all.filter(m=>m.content.startsWith(title));
   if(starts.length!==1)throw new ReviewError("Check this week's cover.");
   return all.slice(0,all.indexOf(starts[0])+1).reverse();
 };
 const old=await current();
 if(old.some(m=>m.type!==0||m.attachments?.length||m.embeds?.length)||old[0].content!==stripIndex(old[0].content))
   throw new ReviewError("Check for an already linked edition or other bot posts.");
 const combined=resumeIssue(issue,old.map(m=>m.content));
 const ids=old.map(m=>m.id);
 const parts=combined.posts;
 const digest=hash([weekly,ids,parts]);
 const url=link+weekly+"/"+ids[0];
 const review={url,week,revision:digest,total:parts.length,kept:ids.length,
   tail:old.at(-1)!.content.slice(-340),missing:parts.slice(ids.length).map(s=>tags?tags.display(s):s)};
 if(!revision)return review;
 if(digest!==revision)throw new ReviewError("Preview changed. Review the remaining posts again.");
 const live=await sendIssue(weekly,guild,combined,i=>hash([weekly,ids[0],i]).slice(0,24),true,undefined,ids);
 const verified=await recent();
 const mirror=publishedWeek(verified,[],guild,weekly,app,season,week);
 if(!mirror||mirror.parts.length!==parts.length||live.some((s,i)=>verified[live.length-i-1]?.content!==s))
    throw new ReviewError("Check the published edition in Discord before retrying.");
 return {...review,missing:[],done:true};
}

import {stability,insertWatch,watchText} from "./stability";
import {linkedCover} from "./weekIndex";
import {photos} from "./newsImages";
import {weekNumber} from "./dynasty";

export async function addStability(room:SeasonData,revision?:string){
 const league=Number(process.env.GENESIS_LEAGUE_ID);
 const [source,{weekly,recent,roleFormatter,guild,link}]=await Promise.all([connectDynasty(league,process.env.DYNASTY_API_KEY!.trim()),weeklyChannels()]);
 const [snap,grades,live]=await Promise.all([snapshotFrom(source,true),source.api.listSchoolGrades(),recent()]);
 const season=room.seasonYear,week=room.currentWeek-1,app=process.env.DISCORD_APPLICATION_ID!.trim();
 if(weekNumber(snap.league.data.season_text,season)!==week||snap.standings?.period.season!==season||snap.standings.league_id!==league)throw new ReviewError("Refresh the current Dynasty week.");
 const data=stability(grades,snap.standings,await previousStability(source,grades).catch(()=>null));
 if(!data)throw new ReviewError("Check Coach Stability coverage. Grades "+grades.data.find(g=>/coach stability/i.test(g.grade))?.rows.length+", standings "+snap.standings.data.length+", conferences "+[...new Set(snap.standings.data.map(s=>s.conference))].join(", "));
 const old=editionPosts(live.map(m=>({...m,reactions:[],edited_timestamp:null,pinned:false,thread:undefined})),app,weekly,season,week);
 if(!old.length||old.some(p=>live.find(m=>m.id===p.id)?.attachments?.length))throw new ReviewError("Check the current published edition.");
 const tags=roleFormatter?.(room);
 const original=old.map(m=>m.content);
 let body=watchText(data,tags?.mention);
 let posts=insertWatch(original,body,true);
 if(!posts){
   body=watchText(data).replaceAll("**","").replaceAll(" · #"," #");
   posts=insertWatch(original,body,true);
 }
 if(!posts)throw new ReviewError("Check the footer length or an existing Coach Stability section. "+body.length+" characters.");
 const ids=old.map(m=>m.id);
 const cover=linkedCover(posts,ids,guild,weekly);
 const digest=hash([old,posts,cover]);
 const result={week,url:link+weekly+"/"+ids[0],revision:digest,text:tags?tags.display(body):body,count:data.teams.length};
 if(!revision)return result;
 if(digest!==revision)throw new ReviewError("The edition changed. Review again.");
 const images=await photos(weekly,original);
 if(images)await storePhotos(weekly,posts,images);
 const last=old.length-1;
 const unchanged=await recent();
 if(old.some(m=>!unchanged.some(x=>x.id===m.id&&x.content===m.content)))throw new ReviewError("Edition changed. Review again.");
 await editWeeklyPost(weekly,ids[last],posts[last]);
 try{
   await editWeeklyPost(weekly,ids[0],cover);
 }catch(err){
   const check=await recent();
   if(check.some(m=>m.id===ids[0]&&m.content===original[0])&&check.some(m=>m.id===ids[last]&&m.content===posts[last]))await editWeeklyPost(weekly,ids[last],original[last]);
   throw err;
 }
 const mirror=publishedWeek(await recent(),[],guild,weekly,app,season,week);
 if(!mirror||mirror.parts.length!==old.length||mirror.parts[last].text!==posts[last])throw new ReviewError("Verify the Discord edition before retrying.");
 return {...result,done:true};
}
