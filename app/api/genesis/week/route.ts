import {readStability} from "@/lib/readStability";
import {stability} from "@/lib/stability";
import { marks } from "@/lib/weekMarks";
import {deliverFilm} from "@/lib/filmDiscord";
import {filmSummary} from "@/lib/filmStorage";
import { addStability,completeWeekly,checkJobData,inspectWeekly,replaceWeekly,restyleWeekly } from "@/lib/weeklyRepost";
import { sweepReady } from "@/lib/readyNotice";
import { adminDB } from "@/lib/genesisStore";
import { archivePending } from "@/lib/pvpArchiveSync";
import { after } from "next/server";
import { retryWarWeek } from "@/lib/warWeekly";
import { discoverWeekChannels } from "@/lib/discordWeekChannels";
import { waitingForAdvance } from "@/lib/postAdvance";
import { audit } from "@/lib/opsJournal";
import { preAdvance } from "@/lib/preAdvance";
import { buildNews } from "@/lib/newsroom";
import { createClient } from "@supabase/supabase-js";
import { reply, withPreviewRoom } from "@/lib/previewRoom";
import { readOperations, writeOperations } from "@/lib/roomStore";
import { isGenesisPreview } from "@/lib/previewScope";
import { getPause } from "@/lib/previewControls";
import { connectDynasty, snapshotFrom } from "@/lib/readDynasty";
import { recruitingFrom } from "@/lib/readRecruiting";
import { buildTeams } from "@/lib/teamDashboard";
import { cached, readStats } from "@/lib/memberReports";
import { readWeeklyAwards } from "@/lib/weeklyAwards";
import { buildCenter } from "@/lib/recruiting";
import { checkBot } from "@/lib/launchRoster";
import { promptStatus } from "@/lib/rtaPrompt";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import { ReviewError, weekNumber } from "@/lib/dynasty";
import {
  prepareWeek,
  type WeeklyRoom,
  type Purpose,
  type Options,
} from "@/lib/weekPrep";
import { previewWeek, publishWeek } from "@/lib/weekDelivery";

export const maxDuration = 120;
type Body = {
  action: "stability" | "jobs" | "completeWeekly" | "layout" | "logos" | "inspectWeekly" | "reviewEdition" | "replaceEdition" | "prepare" | "approve" | "postAdvance" | "syncCurrent";
  purpose?: Purpose;
  revision?: string;
  options?: Options;
};
type Scope = { id: string; room: WeeklyRoom; league: number; apiKey: string };
async function prepare(
  scope: Scope,
  input: Body,
  save?: (room: WeeklyRoom) => Promise<void>,
) {
  if (scope.id !== genesisRoom) return reply({}, 404);
  const { league, room, apiKey } = scope;
  const source = await connectDynasty(league, apiKey);
  if (input.action === "syncCurrent") {
    if (!save) return reply({}, 403);
    const snap = await snapshotFrom(source, true);
    const initial = preAdvance(room, snap, league);
    if (!initial.data.saved) return reply(initial.data);
    const [center, stats, news] = await Promise.all([
      recruitingFrom({ ...source, calendar: () => source.calendar(true) })
        .then((raw) => buildCenter(raw, room, league))
        .catch(() => null),
      Promise.resolve()
        .then(() => readStats(source, buildTeams(room, snap, league)))
        .catch(() => null),
      Promise.resolve()
        .then(() => buildNews(room, snap, league))
        .catch(() => null),
    ]);
    const awards = await readWeeklyAwards(
      source,
      snap,
      room,
      league,
      center,
      room.currentWeek - 1,
      cached,
    ).catch(() => null);
    const { data, next } = preAdvance(room, snap, league, {
      center,
      stats,
      news,
      awards,
    });
    if (next !== room) {
      const latest = await source.api.getLeague();
      if (
        latest.league_id !== league ||
        latest.data_version !== snap.league.data_version ||
        latest.data.current_period?.id !== snap.league.data.current_period?.id
      )
        throw new ReviewError(
          "Dynasty changed during the check. Run it again before advancing.",
        );
      try {
        await save(next);
      } catch {
        return reply(
          {
            error:
              "The room changed while checking. Sync again to include the newest check-ins and scores.",
          },
          409,
        );
      }
    }
    return reply(data);
  }
  const opening =
    input.action === "postAdvance" ? await snapshotFrom(source, true) : null;
  if (opening) {
    const waiting = waitingForAdvance(room, opening, league);
    if (waiting) return reply(waiting);
  }
  const [snap, bot, state, pauses, recruiting, grades] = await Promise.all([
    opening ?? snapshotFrom(source, true),
    checkBot(),
    save ? null : readOperations(scope),
    save
      ? []
      : Promise.all([
          getPause(scope, "weekly"),
          getPause(scope, "picks"),
          getPause(scope, "sportsbook"),
        ]),
    save && input.purpose !== "lines" && input.options?.prompt !== false
      ? recruitingFrom({ ...source, calendar: () => source.calendar(true) })
          .then((raw) => buildCenter(raw, room, league))
          .catch(() => null)
      : null,
    save && input.purpose!=="lines" && input.options?.coverage!==false ? readStability(source) : null,
  ]);
  const week = weekNumber(snap.league.data.season_text, room.seasonYear);
  if (week === null)
    throw new ReviewError("Confirm the regular-season week in Dynasty.");
  const stage = week + 1;
  const prompt =
    input.purpose === "lines"
      ? null
      : await promptStatus(
          scope.id,
          {
            seasonYear: room.seasonYear,
            currentWeek: stage,
            periodLabel: stage === room.currentWeek ? room.periodLabel : null,
          },
          bot,
        );
  const awards =
    save &&
    prompt?.checked &&
    !prompt.postedAt &&
    week > 0 &&
    (input.options?.prompt ?? stage > room.currentWeek)
      ? await readWeeklyAwards(
          source,
          snap,
          room,
          league,
          recruiting,
          week - 1,
          cached,
        ).catch(() => null)
      : null;
  const stats = save
    ? await readStats(source, buildTeams(room, snap, league)).catch(() => null)
    : null;
  // Resolve names afresh at review and approval. The channel ID participates
  // in the revision, and never comes from the browser.
  const routes =
    save &&
    bot?.guildId &&
    input.purpose !== "lines" &&
    (stage > room.currentWeek || input.options?.prompt)
      ? await discoverWeekChannels(
          bot.guildId,
          process.env.DISCORD_BOT_TOKEN!,
        ).catch(() => null)
      : undefined;
  const plan = prepareWeek({
    stability:save?stability(grades?.[0]??null,snap.standings,grades?.[1]):undefined,
    icons:routes?.weekly?await marks(room).catch(()=>({})): {},
    weeklyChannel: routes?.weekly ?? null,
    film: save && input.purpose!=="lines" ? (stage>room.currentWeek ? "" : await filmSummary(room.seasonYear,stage-1).catch(()=>"")) : "",
    stats,
    purpose: input.purpose,
    room,
    league,
    snap,
    bot,
    prompt,
    patch: state?.data,
    options: input.options,
    recruiting,
    awards,
  });
  if (
    save &&
    plan.data.check.include &&
    routes?.advance !== process.env.DISCORD_CHANNEL_ID?.trim()
  )
    plan.data.blockers.push(
      "Could not verify #advance-time. Check the Discord channel and retry.",
    );
  if (
    (input.purpose !== "lines" && pauses[0]) ||
    (plan.jobs.length && (pauses[1] || pauses[2]))
  )
    plan.data.blockers.push(
      "Resume paused weekly, picks or sportsbook controls before approving.",
    );
  if (input.action !== "approve") return reply(plan.data);
  if (input.revision !== plan.data.revision)
    return reply(
      {
        error:
          "A check-in, schedule, line or Discord post changed. Prepare again to review the latest week.",
      },
      409,
    );
  if (state && !save) {
    const next = previewWeek(plan, state.data, input.revision);
    try {
      await writeOperations(scope, next, state.etag);
    } catch {
      return reply(
        {
          error:
            "Couldn’t confirm the preview save. Prepare again to check what was saved.",
        },
        409,
      );
    }
  } else if (save && !state) {
    try {
      let committed=false;
      const last=plan.data.year+"/"+plan.stage+"/weekly-preview/"+(plan.posts.length-1);
      const receipt=plan.data.year+"/"+plan.stage+"/film-preview";
      const trigger = await publishWeek(plan, input.revision, async next=>{
        const moved=plan.data.move && next.currentWeek===room.currentWeek+1;
        const include=moved && plan.posts.length>0 && next.weekDeliveries?.[last]==="posted";
        await save(include ? {...next,weekDeliveries:{...next.weekDeliveries,[receipt]:"posted"}} : next);
        if(moved && !committed){
          committed=true;
          after(async()=>{await deliverFilm().catch(()=>console.warn("Film advance queued for retry"))});
        }
      });
      if (plan.data.check.include)
        after(async () => {
          await sweepReady(adminDB(), plan.target, snap, league);
        });
      if (trigger) after(() => archivePending(undefined, trigger));
    } catch (e) {
      if (e instanceof ReviewError) throw e;
      return reply(
        {
          error:
            "Delivery stopped. Check RTA and Discord for partial results before preparing again.",
        },
        409,
      );
    }
  } else return reply({}, 403);
  if (save && !state && plan.data.move) after(retryWarWeek);
  if (save && !state)
    await audit(
      room,
      "Approved " + plan.data.label + " · " + plan.jobs.length + " matchups",
    );
  return reply({
    approved: true,
    purpose: plan.data.purpose,
    preview: !!state,
    label: plan.data.label,
    advanced: plan.data.move,
    threads: plan.jobs.map((j) => j.title),
    prompt: plan.data.check.include,
    recap: plan.data.check.withRecap,
    reports: plan.data.check.posts.length,
  });
}

async function live(request: Request, input: Body) {
  if (!weeklyRelease()) return reply({}, 404);
  const token = /^Bearer (\S+)$/i.exec(
    request.headers.get("authorization") || "",
  )?.[1];
  if (!token) return reply({ error: "Sign in as commissioner." }, 401);
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
  const {
    data: { user },
    error,
  } = await admin.auth.getUser(token);
  if (error || !user) return reply({ error: "Sign in as commissioner." }, 401);
  const { data: row } = await admin
    .from("seasons")
    .select("season_data,updated_at")
    .eq("id", genesisRoom)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!row?.season_data || !row.updated_at)
    return reply(
      { error: "Only the Genesis room owner can prepare the week." },
      403,
    );
  if(input.action==="stability"){
    if(input.revision!==undefined&&(typeof input.revision!=="string"||!/^[a-f0-9]{64}$/.test(input.revision)))return reply({},400);
    return reply(await addStability(row.season_data,input.revision));
  }
  if(input.action==="jobs")return reply(await checkJobData());
  if(input.action==="completeWeekly"){
    if(input.revision!==undefined&&!/^[0-9a-f]{64}$/.test(input.revision))return reply({},400);
    const result=await completeWeekly(row.season_data,input.revision);
    if("done" in result){
      for(let attempt=0;attempt<3;attempt++){
        const {data:latest}=await admin.from("seasons").select("season_data,updated_at").eq("id",genesisRoom).eq("user_id",user.id).single();
        const room:WeeklyRoom=latest?.season_data;
        if(!room||room.currentWeek!==row.season_data.currentWeek||room.seasonYear!==row.season_data.seasonYear)break;
        const key=room.seasonYear+"/"+room.currentWeek+"/";
        const weekDeliveries={...room.weekDeliveries};
        for(let i=0;i<result.total;i++)weekDeliveries[key+"weekly-preview/"+i]="posted";
        weekDeliveries[key+"film-preview"]="posted";
        const {data}=await admin.from("seasons").update({season_data:{...room,weekDeliveries},updated_at:new Date(Math.max(Date.now(),Date.parse(latest!.updated_at)+1)).toISOString()}).eq("id",genesisRoom).eq("user_id",user.id).eq("updated_at",latest!.updated_at).select("updated_at").single();
        if(data)return reply(result);
      }
      throw new ReviewError("Discord verified. Delivery receipt pending. Do not repost.");
    }
    return reply(result);
  }
  if(input.action==="layout")return reply(await restyleWeekly(row.season_data));
  if(input.action==="logos")return reply({count:Object.keys(await marks(row.season_data,true)).length,total:row.season_data.players.length});
  if(input.action==="inspectWeekly") return reply(await inspectWeekly());
  if(input.action==="reviewEdition" || input.action==="replaceEdition"){
    if(input.action==="replaceEdition" && (typeof input.revision!=="string"||!/^([0-9a-f]{64})$/.test(input.revision)))return reply({},400);
    return reply(await replaceWeekly(row.season_data,input.action==="reviewEdition"?undefined:input.revision));
  }
  let version = row.updated_at;
  return prepare(
    {
      id: genesisRoom,
      room: row.season_data,
      league: Number(process.env.GENESIS_LEAGUE_ID),
      apiKey: process.env.DYNASTY_API_KEY!.trim(),
    },
    input,
    async (room) => {
      const updated = new Date(
        Math.max(Date.now(), Date.parse(version) + 1),
      ).toISOString();
      const { data, error } = await admin
        .from("seasons")
        .update({ season_data: room, updated_at: updated })
        .eq("id", genesisRoom)
        .eq("user_id", user.id)
        .eq("updated_at", version)
        .select("updated_at")
        .single();
      if (error || !data?.updated_at || data.updated_at === version)
        throw Error("Room changed");
      version = data.updated_at;
    },
  );
}

export async function PUT(request: Request) {
  if (!isGenesisPreview() && !weeklyRelease()) return reply({}, 404);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return reply({}, 415);
  const body = await request.text();
  if (body.length > 16000) return reply({}, 413);
  let input: Body;
  try {
    input = JSON.parse(body);
  } catch {
    return reply({ error: "Invalid request." }, 400);
  }
  if (
    !input ||
    !["stability","jobs","completeWeekly","layout","logos","inspectWeekly","reviewEdition","replaceEdition","prepare", "approve", "postAdvance", "syncCurrent"].includes(
      input.action,
    ) ||
    (input.action === "postAdvance" &&
      (isGenesisPreview() ||
        input.purpose !== "week" ||
        input.revision !== undefined ||
        Object.keys(input.options ?? {}).length > 0)) ||
    (input.purpose !== undefined &&
      input.purpose !== "week" &&
      input.purpose !== "lines")
  )
    return reply({ error: "Invalid action." }, 400);
  if (isGenesisPreview() && ["stability","jobs","completeWeekly","layout","logos","inspectWeekly","reviewEdition","replaceEdition"].includes(input.action)) return reply({},404);
  if (isGenesisPreview())
    return withPreviewRoom(request, false, (scope) => prepare(scope, input));
  try {
    return await live(request, input);
  } catch (e) {
    return e instanceof ReviewError
      ? reply({ error: e.message }, 422)
      : reply(
          {
            error: "Week unavailable. Refresh the room and check Dynasty sync.",
          },
          502,
        );
  }
}
