import { refreshRatings } from "@/lib/refreshRatings";
import { cpuAt } from "@/lib/autopilot";
import { weekNumber } from "@/lib/dynasty";
import { leagueOrigin } from "@/lib/leagueShare";
import { genesisRoom, memberRelease } from "@/lib/genesisRelease";
import { saveSeason } from "@/lib/saveSeason";
import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabaseClient";
import {
  createGenesisPvpThread,
  genesisPvpSidebarThreadName,
  postGenesisPvpThreadMessage,
} from "@/lib/discordPvpThreads";
import {
  buildGenesisLine,
  buildGenesisMatchupHistoryCard,
  genesisStarterMessage,
  withGenesisAwayLine,
} from "@/lib/genesisLines";
import { formatWeekLabel, type SeasonData } from "@/lib/season";
import {
  buildGenesisPickComponents,
  createGenesisPickMatchup,
  syncGenesisLeaderboard,
  syncGenesisPickSummary,
} from "@/lib/genesisPicks";

export const maxDuration = 300;

type PvpThreadPayload = {
  seasonId?: string;
  threadName?: string;
  awayTeam?: string;
  homeTeam?: string;
  neutral?: boolean;
  stage?: string;
  seasonYear?: number;
  awayLineOverride?: number;
  isGameOfWeek?: boolean;
  postStreamInstructions?: boolean;
};

export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.replace(/^Bearer\s+/i, "");

  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: userData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !userData.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: PvpThreadPayload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const seasonId = payload.seasonId?.trim();
  const threadName = payload.threadName?.trim();

  if (!seasonId || !threadName) {
    return NextResponse.json({ error: "seasonId and threadName are required." }, { status: 400 });
  }

  if (threadName.length > 100) {
    return NextResponse.json({ error: "Thread name must be 100 characters or fewer." }, { status: 400 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: "Server not configured." }, { status: 501 });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const { data: season, error: seasonError } = await admin
    .from("seasons")
    .select("user_id, season_data")
    .eq("id", seasonId)
    .maybeSingle();

  if (seasonError || !season) {
    return NextResponse.json({ error: "Season not found." }, { status: 404 });
  }

  if (season.user_id !== userData.user.id) {
    return NextResponse.json({ error: "Only the season commissioner can create PvP threads." }, { status: 403 });
  }

  try {
    const awayTeam = payload.awayTeam?.trim();
    const homeTeam = payload.homeTeam?.trim();
    const seasonData = season.season_data as SeasonData;
    const requestedStage = payload.stage?.trim();
    const stage =
      requestedStage ||
      seasonData.periodLabel?.trim() ||
      formatWeekLabel(seasonData.currentWeek);
    const seasonYear = payload.seasonYear ?? seasonData.seasonYear;

    const stageNumber = (weekNumber(stage, seasonData.seasonYear) ?? seasonData.currentWeek - 1) + 1;
    if ([awayTeam, homeTeam].some(team => cpuAt(seasonData, team, seasonData.currentWeek) || cpuAt(seasonData, team, stageNumber))) {
      return NextResponse.json({ error: "CPU* matchups are excluded from PvP lines and threads." }, { status: 409 });
    }
    if (stage.length > 80) {
      return NextResponse.json(
        { error: "Stage/bowl name must be 80 characters or fewer." },
        { status: 400 }
      );
    }

    if (!Number.isInteger(seasonYear) || seasonYear < 1900 || seasonYear > 3000) {
      return NextResponse.json(
        { error: "seasonYear must be a valid four-digit year." },
        { status: 400 }
      );
    }

    // The website refreshes Genesis history immediately before this
    // request. Keep thread creation fast and deterministic: do not make a
    // second Discord/OpenAI history pass while the user is waiting.
    let nextSeasonData = seasonData;

    const pricing = awayTeam && homeTeam ? await refreshRatings(seasonId, seasonData) : null;
    const generatedLine =
      awayTeam && homeTeam && pricing
        ? {
            ...buildGenesisLine(
              pricing.room,
              awayTeam,
              homeTeam,
              Boolean(payload.neutral), pricing.snapshot, Math.min(stageNumber, seasonData.currentWeek) - 1
            ),
            stage,
            seasonYear,
          }
        : undefined;
    const rawAwayLineOverride = payload.awayLineOverride;
    if (
      rawAwayLineOverride != null &&
      (!Number.isFinite(rawAwayLineOverride) ||
        Math.abs(rawAwayLineOverride) > 100 ||
        !Number.isInteger(rawAwayLineOverride * 2))
    ) {
      return NextResponse.json(
        { error: "The confirmed line must be between -100 and +100 in half-point increments." },
        { status: 400 }
      );
    }
    const line =
      generatedLine && rawAwayLineOverride != null
        ? withGenesisAwayLine(generatedLine, rawAwayLineOverride)
        : generatedLine;

    const matchupId = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    const pickComponents =
      line && awayTeam && homeTeam
        ? buildGenesisPickComponents(seasonId, matchupId, line)
        : [];

    const lineMovement =
      generatedLine && line
        ? `📈 **Line movement:** Model **${generatedLine.displayLine}** → Final **${line.displayLine}**`
        : null;
    const starterMessage = line
      ? `${payload.isGameOfWeek ? "⭐ **GENESIS GAME OF THE WEEK**\n\n" : ""}${genesisStarterMessage(threadName, line)}${lineMovement ? `\n\n${lineMovement}` : ""}\n\n🎯 **Make your pick and wager:** choose a side, then enter a whole-dollar wager from your available **$500 starting bankroll**. ${seasonId === genesisRoom && memberRelease() ? "Coaches, paste your Twitch or YouTube stream here at kickoff to close picks. Genesis checks Dynasty for the final.\n🔒 Submit here or in [Genesis Betting](<" + leagueOrigin + "/#picks>). Your team and amount are final on both." : "🔒 Your side and wager lock immediately."}\n👀 **Public wagers:** after submission, your selected side and exact wager amount appear in the shared picks-and-wagers summary for everyone.\n💵 **Bankroll recovery:** your actual league team earns you **+$25 for a PvP win** or **+$5 for a CPU win**.\n🚫 If your team is playing in this matchup, you cannot wager on this game.`
      : undefined;
    const sidebarThreadName = genesisPvpSidebarThreadName(
      threadName,
      Boolean(payload.isGameOfWeek)
    );

    const mappedAwayRoleId = awayTeam
      ? nextSeasonData.discordTeamRoleIds?.[awayTeam]
      : undefined;
    const mappedHomeRoleId = homeTeam
      ? nextSeasonData.discordTeamRoleIds?.[homeTeam]
      : undefined;
    const mappedTeamRoleIds = [
      mappedAwayRoleId,
      mappedHomeRoleId,
    ].filter((value): value is string => Boolean(value));
    const fallbackRoleNames = [
      awayTeam && !mappedAwayRoleId ? awayTeam : undefined,
      homeTeam && !mappedHomeRoleId ? homeTeam : undefined,
    ].filter((value): value is string => Boolean(value));

    const result = await createGenesisPvpThread(
      sidebarThreadName,
      starterMessage,
      [],
      pickComponents,
      fallbackRoleNames,
      mappedTeamRoleIds
    );

    let matchupHistoryWarning: string | undefined;
    if (line && awayTeam && homeTeam) {
      try {
        await postGenesisPvpThreadMessage(
          result.thread.id,
          buildGenesisMatchupHistoryCard(nextSeasonData, awayTeam, homeTeam, {
            stage,
            seasonYear,
          })
        );
      } catch (error) {
        matchupHistoryWarning =
          error instanceof Error
            ? error.message
            : "Could not post Genesis matchup history.";
      }
    }

    let streamInstructionsWarning: string | undefined;
    let streamInstructionsPosted = false;

    if (payload.postStreamInstructions) {
      try {
        await postGenesisPvpThreadMessage(
          result.thread.id,
          [
            "📅 **KICKOFF / GAME START INSTRUCTIONS**",
            seasonId === genesisRoom && memberRelease()
              ? "Propose a kickoff like **tomorrow 8 PM ET** here or use **/schedule**. Both coaches tap **Confirm kickoff**. Use **Suggest another time** to start a fresh vote."
              : "Either matchup player or the commissioner can use **/schedule** in this thread to set or update kickoff. **/kickoff** remains available as an alias. Choose the date, time, and time zone when you run the command.",
            "RTA will show the kickoff in each Discord user's local time, post a reminder about 30 minutes before kickoff, and auto-lock Genesis picks at kickoff unless the commissioner disabled auto-lock.",
            "",
            "When the game is about to start, either matchup player or the commissioner can use **/stream** in this thread and paste the YouTube or Twitch link.",
            "",
            "Using **/stream** will:",
            "• post the stream publicly in this game thread",
            "• mark the game as started",
            "• immediately close Genesis voting at the locked line",
            "",
            "After the game, either matchup player or the commissioner can use **/final** to submit the score. The same command can be used to correct an already-entered final score.",
          ].join("\n")
        );
        streamInstructionsPosted = true;
      } catch (error) {
        streamInstructionsWarning =
          error instanceof Error
            ? error.message
            : "Could not post the /stream instructions.";
      }
    }

    let pickSummaryWarning: string | undefined;

    if (line && awayTeam && homeTeam) {
      const currentPicks = nextSeasonData.genesisPicks || { matchups: [] };
      const matchup = {
        ...createGenesisPickMatchup({
          id: matchupId,
          threadId: result.thread.id,
          threadName: result.thread.name || threadName,
          createdAt: new Date().toISOString(),
          seasonYear,
          seasonWeek: nextSeasonData.currentWeek,
          stage,
          line,
          modelLine: generatedLine,
          isGameOfWeek: Boolean(payload.isGameOfWeek),
          starterMessageId: result.starterMessageId,
        }),
        teamRoleIds: result.taggedRoleIds,
        watch: { since: Date.now(), kickoffSince: Date.now() },
      };

      const summary = await syncGenesisPickSummary(matchup);
      const summaryWarnings = summary.warning ? [summary.warning] : [];
      const priorMatchups = payload.isGameOfWeek
        ? await Promise.all(
            currentPicks.matchups.map(async (item) => {
              if (
                item.seasonWeek !== nextSeasonData.currentWeek ||
                !item.isGameOfWeek
              ) {
                return item;
              }
              const displaced = await syncGenesisPickSummary(
                { ...item, isGameOfWeek: false },
                { createIfMissing: false }
              );
              if (displaced.warning) summaryWarnings.push(displaced.warning);
              return displaced.matchup;
            })
          )
        : currentPicks.matchups;
      pickSummaryWarning = summaryWarnings.length
        ? summaryWarnings.join(" ")
        : undefined;

      nextSeasonData = {
        ...nextSeasonData,
        genesisPicks: {
          ...currentPicks,
          bankrollStartedAt:
            currentPicks.bankrollStartedAt || new Date().toISOString(),
          matchups: [...priorMatchups, summary.matchup],
        },
      };
    }

    const leaderboard = await syncGenesisLeaderboard(nextSeasonData);
    nextSeasonData = leaderboard.seasonData;

    const { error: updateError } = await saveSeason(admin, seasonId, nextSeasonData);

    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      threadId: result.thread.id,
      threadName: result.thread.name || threadName,
      stage,
      seasonYear,
      genesisRoleTagged: result.genesisRoleTagged,
      taggedPlayers: result.taggedUserIds.length,
      taggedTeamRoles: result.taggedRoleIds.length,
      line,
      isGameOfWeek: Boolean(payload.isGameOfWeek),
      leaderboardChannelId: nextSeasonData.genesisPicks?.leaderboardChannelId,
      leaderboardWarning: leaderboard.warning,
      streamInstructionsPosted,
      streamInstructionsWarning,
      matchupHistoryWarning,
      pickSummaryWarning,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Discord error.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
