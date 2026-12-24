import { queueArchive } from "./pvpArchive";
import { randomUUID } from "node:crypto";
import {
  type Plan,
  type WeeklyRoom,
  fingerprint,
  verifyApproval,
} from "./weekPrep";
import { weekButtons, kickoffButton } from "./discordCards";
import { queue, thread } from "./discordOutbox";
import { startWeek, type Patch } from "./roomPreview";
import {
  buildGenesisPickComponents,
  createGenesisPickMatchup,
} from "./genesisPicks";
import { createGenesisPvpThread } from "./discordPvpThreads";
import { sendDiscordMessage, sendWeeklyText } from "./discordSend";
import { genesisRoom, weeklyRelease } from "./genesisRelease";
import { ReviewError } from "./dynasty";

type Job = Plan["jobs"][number];
function matchup(
  plan: Plan,
  job: Job,
  id: string,
  threadId: string,
  time: string,
  starterMessageId?: string,
) {
  return createGenesisPickMatchup({
    id,
    threadId,
    threadName: job.title,
    createdAt: time,
    seasonYear: plan.data.year,
    seasonWeek: plan.stage,
    stage: plan.data.label,
    line: job.line,
    modelLine: job.model,
    starterMessageId,
  });
}

// One private register update for the whole approval. This path has no send callback.
export function previewWeek(
  plan: Plan,
  patch: Patch,
  revision: unknown,
  now = Date.now(),
) {
  verifyApproval(plan, revision);
  if (!plan.data.preview) throw new ReviewError("Preview plan required.");
  const { year, check } = plan.data;
  const { stage } = plan;
  const time = new Date(now).toISOString();
  const next = {
    ...(plan.data.purpose === "lines" ? patch : startWeek(patch, stage)),
    games: [...patch.games],
    version: patch.version + 1,
    ...(plan.data.purpose === "week" ? { botStage: stage } : {}),
  };
  if (plan.window) next.window = plan.window;
  if (check.include) {
    next.preparedPromptStage = stage;
    queue(next, {
      channel: "weekly",
      name: "Week check-in",
      time,
      text: check.text,
      controls: weekButtons(year, stage),
    });
  }
  for (const job of plan.jobs) {
    const id = "preview-" + randomUUID();
    const m = matchup(plan, job, id, id, time);
    next.games.push(m);
    queue(next, {
      ...thread(m),
      name: "PvP thread",
      time,
      text: job.text,
      controls: [
        [kickoffButton(year, stage, { key: fingerprint(id).slice(0, 24) })],
      ],
    });
  }
  return next;
}

// Reserve one delivery in the owner row BEFORE contacting Discord. In case of
// timeouts or an intervening check-in, fail closed for manual reconciliation.
// Do not roll back a reservation if Discord might have accepted the request.
type Save = (room: WeeklyRoom) => Promise<void>;
export async function publishWeek(plan: Plan, revision: unknown, save: Save) {
  if (!weeklyRelease() || plan.data.preview)
    throw new ReviewError("Publishing is disabled.");
  verifyApproval(plan, revision);
  const { weeklyChannel } = plan;
  const posts = plan.data.check.posts;
  if (
    posts.length &&
    (!weeklyChannel ||
      !/^[1-9]\d{15,20}$/.test(weeklyChannel) ||
      weeklyChannel === process.env.DISCORD_CHANNEL_ID?.trim())
  )
    throw new ReviewError("Verify #weekly-preview before publishing.");
  let current = plan.target;
  async function record(
    key: string,
    status: "reserved" | "posted",
    room = current,
  ) {
    current = {
      ...room,
      weekDeliveries: { ...room.weekDeliveries, [key]: status },
    };
    await save(current);
  }
  if (plan.data.check.include) {
    await record(plan.checkKey, "reserved");
    const result = await sendDiscordMessage(plan.message);
    if (!result.ok) throw Error("Discord check-in unconfirmed");
    await record(plan.checkKey, "posted");
  }
  const posted: string[] = [];
  for (const job of plan.jobs) {
    await record(job.key, "reserved");
    const id = randomUUID().replaceAll("-", "").slice(0, 12);
    const result = await createGenesisPvpThread(
      job.title,
      job.text,
      [],
      buildGenesisPickComponents(genesisRoom, id, job.line),
      [],
      job.roles,
    );
    const time = new Date().toISOString();
    const game = {
      ...matchup(
        plan,
        job,
        id,
        result.thread.id,
        time,
        result.starterMessageId,
      ),
      forecast: job.forecast,
      teamRoleIds: result.taggedRoleIds,
      watch: { since: Date.now(), kickoffSince: Date.now() },
    };
    const picks = current.genesisPicks ?? { matchups: [] };
    posted.push(game.threadId);
    const saved = {
      ...current,
      genesisPicks: {
        ...picks,
        bankrollStartedAt: picks.bankrollStartedAt || time,
        matchups: [...picks.matchups, game],
      },
    };
    // Commit the archive request with the final successful thread, never
    // during preview, check-in only, or an incomplete batch.
    await record(
      job.key,
      "posted",
      posted.length === plan.jobs.length ? queueArchive(saved, posted) : saved,
    );
  }
  // The approved RTA post and matchups take priority over the newsletter.
  if (weeklyChannel)
    for (const [index, content] of posts.entries()) {
      const key =
        plan.data.year + "/" + plan.stage + "/weekly-preview/" + index;
      await record(key, "reserved");
      try {
        const result = await sendWeeklyText(
          weeklyChannel,
          content,
          fingerprint([genesisRoom, key]).slice(0, 24),
        );
        if (!result.ok) throw Error();
        await record(key, "posted");
      } catch {
        throw new ReviewError(
          "RTA and selected matchups were posted. Verify #weekly-preview part " +
            (index + 1) +
            " of " +
            posts.length +
            " before retrying. Do not advance again.",
        );
      }
    }
  if (!plan.data.check.include && !plan.jobs.length && plan.data.move)
    await save(current);
  return posted[0];
}
