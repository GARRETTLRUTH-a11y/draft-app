import { config as botConfig } from "@/lib/botStore";
import { initial } from "@/lib/botDesk";
import { runDesk } from "@/lib/botWork";
import { scheduledClient } from "@/lib/scheduledReads";
import { notifyJoin } from "@/lib/joinNotification";
import { syncKickoffEvents } from "@/lib/kickoffEvents";
import {syncMedia} from "@/lib/pvpMedia";
import { cleanAdvance } from "@/lib/advanceHistory";
import { refreshBoard, sweepReady } from "@/lib/readyNotice";
import { updateHeaders } from "@/lib/pvpHeaders";
import { archivePending, due } from "@/lib/pvpArchiveSync";
import { activeBatch } from "@/lib/pvpArchive";
import { after } from "next/server";
import { processRoles } from "@/lib/roleSync";
import { syncTitles } from "@/lib/pvpTitleSync";
import { pollKickoff } from "@/lib/kickoffBot";
import type { Message } from "@/lib/pvpStream";
import { cpuMatch } from "@/lib/autopilot";
import { createClient } from "@supabase/supabase-js";
import { getCache } from "@vercel/functions";
import { weeklyRelease } from "@/lib/genesisRelease";
import { readSnapshot } from "@/lib/readDynasty";
import { thisWeek } from "@/lib/playerWeek";
import { advanceWatch, verifiedResults } from "@/lib/pvpWatch";
import { scanStream, verifyThread, type Stream } from "@/lib/pvpStream";
import { deliverGame } from "@/lib/pvpDispatch";
import { readWagerRoom, replace } from "@/lib/wagerStore";
import type { SeasonData, GenesisPickMatchup as Game } from "@/lib/season";

export const maxDuration = 60;
async function scores(room: SeasonData, games: Game[], now: number) {
  const active = games.filter(
    (g) => g.status === "open" || (g.status === "locked" && !g.watch?.delayed),
  );
  if (!active.length) return;
  const cache = getCache();
  const league = Number(process.env.GENESIS_LEAGUE_ID);
  const key = [
    "genesis-pvp-score-time",
    league,
    room.seasonYear,
    room.currentWeek,
  ].join("/");
  const previous = Number(await cache.get(key).catch(() => null)) || 0;
  const asking = active.some(
    (g) =>
      g.status === "locked" &&
      !g.resultPromptSentAt &&
      now >= (g.watch?.nextAsk ?? Date.parse(g.lockedAt || "") + 3600000),
  );
  const interval = active.some((g) => g.status === "locked") ? 100000 : 260000;
  if (!asking && active.every((g) => g.watch) && now - previous < interval)
    return;
  try {
    const snapshot = await readSnapshot(
      league,
      process.env.DYNASTY_API_KEY!.trim(),
      true,
    );
    const result = verifiedResults(room, snapshot, league, now);
    await cache.set(key, now, { ttl: 300 }).catch(() => {});
    return { result, snapshot };
  } catch {
    console.warn("Genesis PvP waiting for an aligned Dynasty snapshot");
  }
}
export async function GET(request: Request) {
  if (
    !weeklyRelease() ||
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 404 });
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  scheduledClient(db);
  const preferences = botConfig(db).catch(()=>null);
  after(async () => {if ((await preferences)?.options.newCoach!==false) await notifyJoin(db);});
  // Reconcile new claims and account links independently of game activity.
  after(async () => {
    try {
      if((await preferences)?.options.claims!==false)await processRoles(db);
    } catch {
      console.warn("Genesis team roles deferred");
    }
  });
  const now = Date.now();
  const row = await readWagerRoom(db);
  if (!row) return new Response(null, { status: 503 });
  const room = row.season_data;
  const cfg=await preferences, enabled=cfg?.options||initial;
  if(cfg)after(()=>runDesk(db,room,cfg,now).catch(()=>console.warn("Genesis Bot desk will retry")));
  if(enabled.events)after(() => syncKickoffEvents(db).catch(() => console.warn("Genesis kickoff events deferred")));
  if(enabled.media) after(() => syncMedia(db, room));
  if(enabled.headers) after(() => updateHeaders(db, room));
  after(() =>
    cleanAdvance(db, room).catch(() =>
      console.warn("Genesis advance cleanup pending"),
    ),
  );
  if(enabled.archive) if (due(activeBatch(room), now)) after(() => archivePending(db));
  const games = (room.genesisPicks?.matchups || []).filter(
    (g) =>
      thisWeek(room, g) &&
      !cpuMatch(room, g) &&
      g.status !== "voided" &&
      (g.status !== "settled" ||
        g.watch?.notice ||
        g.watch?.sync ||
        g.kickoffProposal?.status === "pending" ||
        g.kickoffProposal?.dirty),
  );
  // Settled games leave the score watcher, but still need their Discord titles reconciled.
  if (!games.length) {
    after(() => refreshIfChanged(db, room));
    if(enabled.titles) await reconcileTitles(room);
    return new Response(null, { status: 204 });
  }
  let errors = 0,
    checked = 0,
    locks = 0,
    finals = 0;
  const chat = new Map<string, { guild: string; messages: Message[] }>();
  const streams = new Map<string, Stream | null>();
  const [scan] = await Promise.all([
    scores(room, games, now),
    Promise.all(
      games.map(async (g) => {
        try {
          if (
            games.filter(
              (other) => other.threadId === g.threadId || other.id === g.id,
            ).length !== 1
          )
            throw Error();
          const guild = await verifyThread(g);
          streams.set(g.id, null);
          if (g.kickoffProposal) chat.set(g.id, { guild, messages: [] });
          if (
            g.status === "open" ||
            (g.status === "locked" &&
              !g.ruling &&
              !g.watch?.stream &&
              !g.watch?.delayed &&
              !g.watch?.candidate &&
              now - Date.parse(g.lockedAt || "") < 150 * 60000)
          ) {
            const messages: Message[] = [];
            const signal = await scanStream(
              db,
              room,
              g.watch ? g : { ...g, watch: { since: now } },
              guild,
              messages,
            );
            if (g.status === "open") chat.set(g.id, { guild, messages });
            streams.set(g.id, signal);
            checked++;
          }
        } catch {
          errors++;
          console.warn("Genesis PvP thread check unavailable");
        }
      }),
    ),
  ]);
  const result = scan?.result;
  let next = room;
  for (const g of games) {
    if (!streams.has(g.id)) continue;
    next = advanceWatch(next, g, now, streams.get(g.id) ?? null, result?.(g));
  }
  if (next !== room && !(await replace(db, row, next)))
    return new Response(null, { status: 409 });
  after(() => refreshIfChanged(db, next, scan?.snapshot));
  for (const m of next.genesisPicks!.matchups) {
    if (!streams.has(m.id)) continue;
    const prior = games.find((g) => g.id === m.id)!;
    if (prior.status !== m.status) {
      if (m.status === "locked") locks++;
      if (m.status === "settled") finals++;
    }
    if (!m.watch?.notice && !m.watch?.sync) continue;
    try {
      await deliverGame(db, m.id);
    } catch {
      errors++;
      console.warn("Genesis PvP delivery deferred");
    }
  }
  // Always commit stream locks and finals first. Chat suggestions never
  // postpone a lock, hold up a wager, or reopen a game.
  for (const m of next.genesisPicks!.matchups) {
    const thread = chat.get(m.id);
    if (!thread || (!m.kickoffProposal && !thread.messages.length)) continue;
    try {
      if(enabled.proposals) await pollKickoff(db, next, m, thread.guild, thread.messages, Date.now());
    } catch {
      errors++;
      console.warn("Genesis kickoff proposal deferred");
    }
  }
  if(enabled.titles) await reconcileTitles(next);
  const summary = {
    games: games.length,
    checked,
    snapshot: !!result,
    locks,
    finals,
    errors,
  };
  console.info("Genesis PvP watch", JSON.stringify(summary));
  return Response.json(summary, {
    status: errors ? 503 : 200,
    headers: { "Cache-Control": "private, no-store" },
  });
}

// Title failures must not block wagers or repeat a final announcement.
async function reconcileTitles(room: SeasonData) {
  const result = await syncTitles(room).catch(() => null);
  if (!result || result.verified || result.pending)
    console.info("Genesis PvP titles", JSON.stringify(result));
}

async function refreshIfChanged(
  db: Parameters<typeof refreshBoard>[0],
  room: SeasonData,
  snapshot?: Awaited<ReturnType<typeof readSnapshot>>,
) {
  try {
    const cache = getCache(),
      key = "rta-play-v3/" + room.seasonYear + "/" + room.currentWeek;
    const state = JSON.stringify(
      (room.genesisPicks?.matchups ?? [])
        .filter((g) => thisWeek(room, g))
        .map((g) => [
          g.id,
          g.status,
          g.scheduledKickoffAt,
          g.cpuOnly,
          g.watch?.stream?.at,
          g.watch?.delayed,
          g.watch?.review,
          g.watch?.candidate?.first,
          g.ruling?.kind,
        ]),
    );
    if (!snapshot && (await cache.get(key)) === state) return;
    const updated = snapshot
      ? await sweepReady(
          db,
          room,
          snapshot,
          Number(process.env.GENESIS_LEAGUE_ID),
        )
      : await refreshBoard(db, room);
    if (updated !== "pending") await cache.set(key, state, { ttl: 600 });
  } catch {
    console.warn("Genesis board refresh pending");
  }
}
