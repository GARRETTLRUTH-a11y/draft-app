import { reminderRows, scheduledClient } from "@/lib/scheduledReads";
import { thisWeek } from "@/lib/playerWeek";
import { genesisRoom, memberRelease, weeklyRelease } from "@/lib/genesisRelease";
import { syncWager } from "@/lib/wagerStore";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { buildDiscordMessage } from "@/lib/discordMessages";
import { sendDiscordMessage } from "@/lib/discordSend";
import {
  genesisPvpSidebarThreadName,
  renameGenesisPvpThread,
} from "@/lib/discordPvpThreads";
import {
  postGenesisFinalScorePrompt,
  postGenesisKickoffReminder,
  postGenesisScheduledLockNotice,
  postGenesisWeeklyRecap,
  syncGenesisLeaderboard,
  syncGenesisPickSummary,
  syncGenesisStarterButtons,
} from "@/lib/genesisPicks";
import {
  buildWeekSummary,
  formatAdvanceWindow,
  periodHeading,
  REMINDER_TIMEZONE,
  type ReminderSchedule,
  type SeasonData,
} from "@/lib/season";

// How long a reminder stays "due" after its target time before being
// skipped for the day. GitHub Actions scheduled workflows are NOT
// reliable timers -- GitHub's own docs warn runs can be arbitrarily
// delayed under load, and in practice this project's every-10-minutes
// schedule has actually landed with gaps over 90 minutes. This window is
// intentionally wide (not just the nominal 10-minute interval) so a
// reminder still fires even if the scheduler misses several beats in a
// row; a proper fix is a more reliable external trigger (e.g.
// cron-job.org) hitting this route instead of/alongside GitHub Actions.
const FIRE_WINDOW_MINUTES = 90;
const GENESIS_FINAL_PROMPT_DELAY_MS = 60 * 60 * 1000;
const GENESIS_KICKOFF_REMINDER_LEAD_MS = 30 * 60 * 1000;
const GENESIS_WEEKLY_RECAP_MINUTE = 9 * 60;

function nowInTimeZone(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdayIndex: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  // Some ICU implementations render midnight as "24" with hour12: false.
  const hour = get("hour") === "24" ? 0 : Number(get("hour"));

  return {
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
    minutesOfDay: hour * 60 + Number(get("minute")),
    dayOfWeek: weekdayIndex[get("weekday")] ?? 0,
  };
}

function timeToMinutes(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + (minute || 0);
}

function dateKeyForTimestamp(timestamp: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function shiftDateKey(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days, 12))
    .toISOString()
    .slice(0, 10);
}

function recapDateLabel(startDateKey: string, endDateKey: string) {
  const format = (dateKey: string, includeYear: boolean) => {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      ...(includeYear ? { year: "numeric" } : {}),
      timeZone: "UTC",
    }).format(new Date(Date.UTC(year, month - 1, day, 12)));
  };
  return `${format(startDateKey, false)} – ${format(endDateKey, true)}`;
}

function isDue(
  reminder: ReminderSchedule,
  dateKey: string,
  minutesOfDay: number,
  dayOfWeek: number
) {
  if (!reminder.enabled) return false;
  if (reminder.lastSentDate === dateKey) return false;

  if (reminder.oneTime) {
    if (reminder.date !== dateKey) return false;
  } else if (!reminder.daysOfWeek.includes(dayOfWeek)) {
    return false;
  }

  const elapsed = minutesOfDay - timeToMinutes(reminder.time);
  return elapsed >= 0 && elapsed < FIRE_WINDOW_MINUTES;
}

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.replace(/^Bearer\s+/i, "");

  if (!process.env.CRON_SECRET || token !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!serviceRoleKey || !supabaseUrl) {
    return NextResponse.json(
      { error: "Reminders are not fully configured on the server." },
      { status: 501 }
    );
  }

  // Service-role client: bypasses RLS deliberately, since this route has no
  // signed-in user (it's called by a scheduler, not a browser) and needs to
  // read/update every season's reminder schedule. Never exposed to clients.
  const admin = scheduledClient(createClient(supabaseUrl, serviceRoleKey));
  let seasons;
  try {
    seasons = await reminderRows(admin);
  } catch {
    return NextResponse.json({ error: "Reminder lookup failed" }, { status: 500 });
  }

  const { dateKey, minutesOfDay, dayOfWeek } = nowInTimeZone(REMINDER_TIMEZONE);

  let sentCount = 0;
  let genesisFinalPromptCount = 0;
  let genesisKickoffReminderCount = 0;
  let genesisScheduledLockCount = 0;
  let genesisWeeklyRecapCount = 0;
  let genesisGameOfWeekRenameCount = 0;
  const nowMs = Date.now();

  for (const row of seasons || []) {
    const seasonData = row.season_data as SeasonData;
    const reminders = seasonData.reminders || [];

    let changed = false;

    const nextReminders: ReminderSchedule[] = [];
    for (const reminder of reminders) {
      if (!isDue(reminder, dateKey, minutesOfDay, dayOfWeek)) {
        nextReminders.push(reminder);
        continue;
      }

      const message =
        reminder.messageStyle === "limited"
          ? buildDiscordMessage({
              type: "nudge",
              seasonId: row.id,
              periodHeading: periodHeading(
                seasonData.periodLabel,
                seasonData.currentWeek,
                seasonData.seasonYear
              ),
              plannedAdvanceTime: formatAdvanceWindow(seasonData.advanceWindow),
              pingEveryone: reminder.pingEveryone,
            })
          : buildDiscordMessage({
              type: "reminder",
              seasonId: row.id,
              periodHeading: periodHeading(
                seasonData.periodLabel,
                seasonData.currentWeek,
                seasonData.seasonYear
              ),
              summary: buildWeekSummary(seasonData, seasonData.currentWeek),
              plannedAdvanceTime: formatAdvanceWindow(seasonData.advanceWindow),
              pingEveryone: reminder.pingEveryone,
            });

      if (!message) {
        nextReminders.push(reminder);
        continue;
      }

      const result = await sendDiscordMessage(message);

      if (result.ok) {
        sentCount++;
        changed = true;
        // One-time reminders just don't get pushed back into the list --
        // that's the "goes away after firing" behavior. Recurring ones get
        // lastSentDate stamped so they don't double-fire today.
        if (!reminder.oneTime) {
          nextReminders.push({ ...reminder, lastSentDate: dateKey });
        }
      } else {
        nextReminders.push(reminder);
      }
    }

    let nextGenesisPicks = seasonData.genesisPicks;
    let genesisLeaderboardNeedsRefresh = false;

    if (seasonData.genesisPicks?.matchups?.length) {
      const nextMatchups: NonNullable<SeasonData["genesisPicks"]>["matchups"] = [];

      for (const originalMatchup of seasonData.genesisPicks.matchups) {
        let matchup = originalMatchup;

        const desiredSidebarName = genesisPvpSidebarThreadName(
          matchup.threadName,
          Boolean(matchup.isGameOfWeek)
        );
        if (desiredSidebarName !== matchup.threadName) {
          const renamed = await renameGenesisPvpThread(
            matchup.threadId,
            desiredSidebarName
          );
          if (renamed) {
            matchup = { ...matchup, threadName: desiredSidebarName };
            genesisGameOfWeekRenameCount++;
            changed = true;
          }
        }

        const kickoffMs = matchup.scheduledKickoffAt
          ? new Date(matchup.scheduledKickoffAt).getTime()
          : Number.NaN;

        const kickoffReminderDue =
          matchup.status === "open" &&
          !matchup.kickoffReminderSentAt &&
          Number.isFinite(kickoffMs) &&
          nowMs >= kickoffMs - GENESIS_KICKOFF_REMINDER_LEAD_MS &&
          nowMs < kickoffMs;

        if (kickoffReminderDue) {
          const posted = await postGenesisKickoffReminder(matchup);
          if (posted) {
            genesisKickoffReminderCount++;
            changed = true;
            matchup = {
              ...matchup,
              kickoffReminderSentAt: new Date().toISOString(),
            };
          }
        }

        // The live watcher owns locking and final reminders for current PvPs.
        const managed = row.id === genesisRoom && weeklyRelease() && thisWeek(seasonData, matchup);
        const scheduledLockDue =
          !managed &&
          matchup.status === "open" &&
          matchup.autoLockAtKickoff !== false &&
          Number.isFinite(kickoffMs) &&
          nowMs >= kickoffMs;

        if (scheduledLockDue) {
          matchup = {
            ...matchup,
            status: "locked",
            lockedAt: matchup.scheduledKickoffAt || new Date().toISOString(),
          };

          const summary = await syncGenesisPickSummary(matchup);
          matchup = summary.matchup;
          await syncGenesisStarterButtons(row.id, matchup);
          await postGenesisScheduledLockNotice(matchup);

          genesisScheduledLockCount++;
          genesisLeaderboardNeedsRefresh = true;
          changed = true;
        }

        const lockedMs = matchup.lockedAt
          ? new Date(matchup.lockedAt).getTime()
          : Number.NaN;

        const finalPromptDue =
          !managed &&
          matchup.status === "locked" &&
          !matchup.resultPromptSentAt &&
          Number.isFinite(lockedMs) &&
          nowMs - lockedMs >= GENESIS_FINAL_PROMPT_DELAY_MS;

        if (finalPromptDue) {
          const posted = await postGenesisFinalScorePrompt(row.id, matchup);
          if (posted) {
            genesisFinalPromptCount++;
            changed = true;
            matchup = {
              ...matchup,
              resultPromptSentAt: new Date().toISOString(),
            };
          }
        }

        nextMatchups.push(matchup);
      }

      nextGenesisPicks = {
        ...seasonData.genesisPicks,
        matchups: nextMatchups,
      };

      if (genesisLeaderboardNeedsRefresh) {
        const leaderboard = await syncGenesisLeaderboard({
          ...seasonData,
          genesisPicks: nextGenesisPicks,
        });
        nextGenesisPicks = leaderboard.seasonData.genesisPicks;
      }
    }

    const weeklyRecapDue =
      dayOfWeek === 1 &&
      minutesOfDay >= GENESIS_WEEKLY_RECAP_MINUTE &&
      minutesOfDay < GENESIS_WEEKLY_RECAP_MINUTE + FIRE_WINDOW_MINUTES &&
      nextGenesisPicks?.weeklyRecapLastSentDate !== dateKey;

    if (weeklyRecapDue && nextGenesisPicks) {
      const weekStartDateKey = shiftDateKey(dateKey, -7);
      const weekEndDateKey = shiftDateKey(dateKey, -1);
      const recapMatchups = nextGenesisPicks.matchups.filter((matchup) => {
        if (matchup.status !== "settled" || !matchup.settledAt) return false;
        const settledDateKey = dateKeyForTimestamp(
          matchup.settledAt,
          REMINDER_TIMEZONE
        );
        return settledDateKey >= weekStartDateKey && settledDateKey < dateKey;
      });
      const recap = await postGenesisWeeklyRecap({
        seasonData: { ...seasonData, genesisPicks: nextGenesisPicks },
        matchups: recapMatchups,
        dateLabel: recapDateLabel(weekStartDateKey, weekEndDateKey),
      });

      if (recap.posted || recapMatchups.length === 0) {
        nextGenesisPicks = {
          ...nextGenesisPicks,
          ...recap.seasonData.genesisPicks,
          weeklyRecapLastSentDate: dateKey,
        };
        if (recap.posted) genesisWeeklyRecapCount++;
        changed = true;
      }
    }

    if (changed) {
      await admin
        .from("seasons")
        .update({
          updated_at: new Date().toISOString(),
          season_data: {
            ...seasonData,
            reminders: nextReminders,
            ...(nextGenesisPicks ? { genesisPicks: nextGenesisPicks } : {}),
          },
        })
        .eq("id", row.id)
        .eq("updated_at", row.updated_at);
    }
    if(row.id === genesisRoom && memberRelease()){
      for(const matchup of seasonData.genesisPicks?.matchups ?? []){
        if(matchup.pickSyncPending) await syncWager(admin,matchup.id);
      }
    }
  }

  return NextResponse.json({
    ok: true,
    sent: sentCount,
    genesisFinalPrompts: genesisFinalPromptCount,
    genesisKickoffReminders: genesisKickoffReminderCount,
    genesisScheduledLocks: genesisScheduledLockCount,
    genesisWeeklyRecaps: genesisWeeklyRecapCount,
    genesisGameOfWeekRenames: genesisGameOfWeekRenameCount,
  });
}
