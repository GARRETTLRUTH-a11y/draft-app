import { indexRules } from "./rule-index.mjs";
import { readRules } from "../lib/leagueRules.ts";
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
import { rosterLinks } from "../lib/coachAccess.ts";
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
  for (let attempt=0;attempt<2;attempt++) {
    try {
      const feed = await readRules(env);
      console.log("Genesis rules check", feed.posts.length,"posts");
      await indexRules(feed);
      break;
    } catch(error) {
      const safe=/^(Discord |No unique rules|No readable rules|No searchable rules|Missing guild|Unexpected rules)/.test(error.message);
      console.warn("Genesis rules check unavailable",safe?error.message:error.name);
      if (!attempt) await new Promise(resolve=>setTimeout(resolve,1800));
    }
  }
  const directory = await liveDirectory(admin,room).catch(()=>null);
  if(directory) console.log("Genesis member contacts", JSON.stringify({count:directory.rows.length,missing:directory.rows.filter(x=>!x.tag).map(x=>x.team),linked:directory.rows.filter(x=>x.discord).length,reachable:directory.rows.filter(x=>x.tag||x.discord||x.dynastyName).length}));
  else console.warn("Genesis member contacts unavailable");
  await checkFeeds(room, env).catch(() => console.warn("Genesis member reports unavailable"));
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
  if (!week.verified || !week.aligned || !week.fresh)
    errors.push("Refresh Dynasty and align the original room");
  if (errors.length) throw Error(errors.join(". "));
  console.log(
    "Genesis member checks passed",
    week.room,
    rows.length,
    "coaches",
  );
}
