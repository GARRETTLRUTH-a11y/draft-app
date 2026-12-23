import { rosterLinks, rosterLinkStatus } from "@/lib/coachAccess";
import { memberAccess } from "@/lib/memberAccess";
import { genesisRoom, weeklyRelease } from "@/lib/genesisRelease";
import { connectDynasty, snapshotFrom } from "@/lib/readDynasty";
import {
  statusCheck,
  accountability,
  waitingCoaches,
  scheduleAudit,
  type Observations,
} from "@/lib/leagueOps";
import {
  recipients,
  digest,
  shift,
  reminderMessage,
  type Alarm,
} from "@/lib/opsDelivery";
import { adminDB, append, latest, vault } from "@/lib/genesisStore";
import { audit, type Entry } from "@/lib/opsJournal";
import { checkBot } from "@/lib/launchRoster";
import { sendDiscordMessage } from "@/lib/discordSend";
import { readWagerRoom } from "@/lib/wagerStore";
import { seasonArchive } from "@/lib/seasonArchive";
import type { WeeklyRoom } from "@/lib/weekPrep";

const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const changed = () =>
  reply(
    {
      error:
        "The league or selected coaches changed. Refresh and review before confirming.",
    },
    409,
  );
async function handle(request: Request, write: boolean) {
  try {
    const access = await memberAccess(request);
    if (
      !access?.owner ||
      access.id !== genesisRoom ||
      !weeklyRelease() ||
      !("season_data" in access.data) ||
      !access.data.season_data
    )
      return reply({ error: "Commissioner access required." }, 403);
    const room = access.data.season_data as WeeklyRoom,
      db = adminDB(),
      year = room.seasonYear,
      stage = room.currentWeek,
      version = access.data.updated_at;
    const file = new URL(request.url).searchParams.get("file");
    if (!write && file) {
      if (!/^20\d{2}-\d{13}\.json$/.test(file)) return reply({}, 400);
      const { data } = await db.storage
        .from(vault)
        .download("archives/" + file);
      if (!data) return reply({}, 404);
      return new Response(data, {
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": "attachment; filename=Genesis-" + file,
          "Cache-Control": "private, no-store",
        },
      });
    }
    const input = write ? await request.json().catch(() => null) : null;
    if (
      write &&
      (!version ||
        !input ||
        input.version !== version ||
        input.stage !== stage ||
        input.year !== year)
    )
      return changed();
    const league = Number(process.env.GENESIS_LEAGUE_ID);
    const source = await connectDynasty(
      league,
      process.env.DYNASTY_API_KEY!.trim(),
    ).catch(() => null);
    const snap = source
      ? await snapshotFrom(source, true).catch(() => null)
      : null;
    const status = statusCheck(room, snap, league);
    const age = Date.now() - Date.parse(snap?.league.data.last_sync_at || "");
    const sameSeason =
      !!snap &&
      snap.schedule.season === year &&
      snap.league.data.current_period?.season === year &&
      snap.schedule.data_version === snap.league.data_version &&
      snap.schedule.league_id === league;
    const canArchive = sameSeason && age >= -60000 && age < 3600000;
    const candidates = status.valid
      ? waitingCoaches(room, status.gameReady, status.autoIds)
      : [];
    const [links, alarm] = await Promise.all([
      recipients(db, room, candidates, access.userId).catch(() => null),
      latest<Alarm>(db, shift(room)),
    ]);
    const targets = links?.targets.filter((t) => t.id) || [];
    const review = digest(JSON.stringify(targets));
    if (write) {
      const current = async () =>
        (await readWagerRoom(db))?.updated_at === version;
      if (input.action === "alarm" && typeof input.enabled === "boolean") {
        if (!links?.owner && input.enabled)
          return reply(
            { error: "Link the commissioner account to Discord first." },
            400,
          );
        if (
          input.revision !== alarm.version ||
          alarm.value?.state === "sent" ||
          alarm.value?.state === "sending" ||
          !(await current())
        )
          return changed();
        if (
          !(await append(db, shift(room), alarm.version, {
            state: input.enabled ? "enabled" : "off",
            at: new Date().toISOString(),
            owner: access.userId,
          }))
        )
          return changed();
        await audit(
          room,
          input.enabled ? "Enabled advance alert" : "Disabled advance alert",
        );
        return reply({
          message: input.enabled
            ? "Alert armed for this week."
            : "Alert disabled.",
        });
      }
      if (input.action === "remind") {
        if (
          !status.valid ||
          !targets.length ||
          input.review !== review ||
          !(await current())
        )
          return changed();
        const previous = await latest<{ at: number }>(
          db,
          "remind-" + shift(room),
        );
        if (previous.value && Date.now() - previous.value.at < 300000)
          return reply(
            {
              error:
                "A reminder was attempted recently. Check Discord and wait five minutes before retrying.",
            },
            429,
          );
        if (
          !(await append(db, "remind-" + shift(room), previous.version, {
            at: Date.now(),
          }))
        )
          return changed();
        if (!(await current())) return changed();
        const sent = await sendDiscordMessage(
          reminderMessage(
            room,
            targets.map((t) => t.id!),
            shift(room) + "/remind/" + previous.version,
          ),
        ).catch(() => ({ ok: false }));
        await audit(
          room,
          (sent.ok ? "Reminded · " : "Reminder unconfirmed · ") +
            targets.map((t) => t.team).join(", "),
          !sent.ok,
        );
        return sent.ok
          ? reply({
              message:
                "Discord reminder sent to " + targets.length + " coaches.",
            })
          : reply(
              {
                error:
                  "Delivery unconfirmed. Check the RTA channel before retrying.",
              },
              502,
            );
      }
      if (
        input.action === "archive" &&
        source &&
        snap &&
        canArchive &&
        input.apiVersion === snap.league.data_version
      ) {
        const item = await seasonArchive(room, source, snap, league);
        if (!(await current())) return changed();
        const { error } = await db.storage
          .from(vault)
          .upload(
            "archives/" + year + "-" + Date.now() + ".json",
            Buffer.from(JSON.stringify(item)),
            {
              contentType: "application/json",
              upsert: false,
              cacheControl: "0",
            },
          );
        if (error) throw Error();
        await audit(
          room,
          "Season snapshot saved · " +
            item.records.length +
            " games · " +
            item.awards.length +
            " awards · " +
            item.betting.length +
            " lines · " +
            item.recruiting.length +
            " classes",
        );
        return reply({
          message: "Saved a private season snapshot. " + item.notes.join(" · "),
        });
      }
      return changed();
    }
    const [activity, history, bot, files, accounts] = await Promise.all([
      latest<Entry[]>(db, "journal-" + year),
      latest<Observations>(db, "observations-" + year),
      checkBot().catch(() => null),
      db.storage.from(vault).list("archives", {
        sortBy: { column: "name", order: "desc" },
        limit: 100,
      }),
      rosterLinks(db, genesisRoom, room)
        .then((links) => rosterLinkStatus(room, links))
        .catch(() => null),
    ]);
    const events = (room.coachEvents || [])
      .filter((c) => c.year === year)
      .map((c) => ({
        stage: c.stage,
        at: c.at,
        title:
          c.name +
          " · " +
          c.action +
          " · " +
          [c.from, c.to].filter(Boolean).join(" → "),
      }));
    const log: Entry[] = [...(activity.value || []), ...events].sort((a, b) =>
      b.at.localeCompare(a.at),
    );
    return reply({
      version,
      year,
      stage,
      apiVersion: snap?.league.data_version,
      canArchive,
      archives: files.data?.map((f) => f.name) ?? null,
      valid: status.valid,
      advancedTo: status.advancedTo,
      ready: status.ready,
      summary: status.summary,
      issues: status.issues,
      at: snap?.league.data.last_sync_at,
      bot: bot ? { events: bot.messageContent, endpoint: bot.endpoint } : null,
      accounts,
      lookup: !!links,
      linked: !!links?.owner,
      alarm: alarm.value?.state || "off",
      revision: alarm.version,
      targets: targets.map((t) => t.team),
      review,
      unlinked: links?.targets.filter((t) => !t.id).map((t) => t.team) || [],
      log,
      people: accountability(history.value || {}),
      schedule: sameSeason ? scheduleAudit(room, snap!.schedule.data) : null,
    });
  } catch {
    return reply(
      {
        error:
          "Could not verify all required sources. Refresh and review the log before retrying.",
      },
      503,
    );
  }
}
export const GET = (req: Request) => handle(req, false);
export const POST = (req: Request) => handle(req, true);
