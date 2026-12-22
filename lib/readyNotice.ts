import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cpuAt } from "./autopilot";
import { teamKey } from "./dynasty";
import { weeklyBundle } from "./memberWeek";
import { buildDiscordMessage } from "./discordMessages";
import { sendDiscordMessage } from "./discordSend";
import { readyPlayerIdsForWeek, type SeasonData } from "./season";

const bucket = "genesis-rta-notices";
const options = {
  contentType: "application/json",
  upsert: false,
  cacheControl: "0",
};
type Snapshot = Parameters<typeof weeklyBundle>[1];
type Result = "posted" | "pending" | "already" | "skipped";
const period = (room: SeasonData) =>
  "week-" + room.seasonYear + "-" + room.currentWeek;

function candidates(room: SeasonData, inGame: number[]) {
  const week = room.currentWeek;
  const saved = new Set(readyPlayerIdsForWeek(room, week));
  return room.players.flatMap((p) => {
    if (!p.team || !teamKey(p.team) || cpuAt(room, p.team, week)) return [];
    if (!saved.has(p.id) && !inGame.includes(p.id)) return [];
    const source = saved.has(p.id)
      ? (room.readySourcesByWeek?.[week]?.[p.id] ?? "League")
      : "In game";
    const nonce = createHash("sha256")
      .update("genesis-rta:" + period(room) + ":" + teamKey(p.team))
      .digest("hex")
      .slice(0, 24);
    return [{ player: p, source, nonce }];
  });
}

async function baseline(db: SupabaseClient) {
  const { data, error } = await db.storage.from(bucket).download("start.json");
  if (error || !data) throw Error("No RTA baseline");
  const ids: unknown = JSON.parse(await data.text());
  if (
    !Array.isArray(ids) ||
    !ids.every((s) => typeof s === "string" && /^[a-f0-9]{24}$/.test(s))
  )
    throw Error("Invalid RTA baseline");
  return ids as string[];
}

// Production build only. Cover existing room AND console check-ins once,
// so switching this on never turns an old slate into a batch announcement.
export async function seedReadyNotices(
  db: SupabaseClient,
  room: SeasonData,
  snap: Snapshot | undefined,
  league: number,
) {
  const store = db.storage;
  if (!(await store.getBucket(bucket)).data) {
    await store.createBucket(bucket, {
      public: false,
      allowedMimeTypes: ["application/json"],
      fileSizeLimit: 16384,
    });
  }
  if ((await store.getBucket(bucket)).data?.public !== false)
    throw Error("Cannot verify private RTA storage");
  const files = store.from(bucket);
  const list = await files.list("", { search: "start.json" });
  if (list.error || !list.data) throw Error("Cannot verify RTA startup");
  if (!list.data.some((x) => x.name === "start.json")) {
    const week = snap && weeklyBundle(room, snap, league);
    if (
      !week ||
      week.year !== room.seasonYear ||
      week.stage !== room.currentWeek
    )
      throw Error("Wait for an aligned Dynasty sync to start RTA notices");
    const seed = candidates(room, week.gameReady).map((c) => c.nonce);
    await files.upload(
      "start.json",
      Buffer.from(JSON.stringify(seed)),
      options,
    );
  }
  return (await baseline(db)).length;
}

type Candidate = ReturnType<typeof candidates>[number];
async function deliver(
  db: SupabaseClient,
  room: SeasonData,
  rows: Candidate[],
  send: typeof sendDiscordMessage,
): Promise<Result> {
  if (!rows.length) return "skipped";
  const files = db.storage.from(bucket);
  const folder = period(room);
  const [seed, entries] = await Promise.all([
    baseline(db),
    files.list(folder, { limit: 200 }),
  ]);
  if (entries.error || !entries.data || entries.data.length >= 200)
    throw Error("Cannot verify RTA receipts");
  const done = new Set([
    ...seed,
    ...entries.data.map((e) => e.name.replace(/\.json$/, "")),
  ]);
  let count = 0;
  for (const { player, source, nonce } of rows) {
    if (done.has(nonce)) continue;
    const message = buildDiscordMessage({
      type: "ready",
      seasonTitle: room.seasonTitle + " · " + source,
      playerName: player.name,
      team: player.team,
      week: room.currentWeek,
      period: room.periodLabel || undefined,
    });
    if (!message) continue;
    // Discord enforces the same nonce for racing requests. The durable receipt
    // covers retries outside Discord's short deduplication window.
    const sent = await send({ ...message, nonce, enforce_nonce: true });
    if (!sent.ok) return "pending";
    const path = folder + "/" + nonce + ".json";
    const receipt = Buffer.from(
      JSON.stringify({ at: new Date().toISOString(), source }),
    );
    const result = await files.upload(path, receipt, options);
    if (result.error) {
      const retry = await files.upload(path, receipt, {
        ...options,
        upsert: true,
      });
      if (retry.error) throw Error("Could not persist RTA receipt");
    }
    done.add(nonce);
    if (++count === 5) break;
  }
  return count ? "posted" : "already";
}

export async function postReady(
  db: SupabaseClient,
  room: SeasonData,
  id: number,
  send = sendDiscordMessage,
): Promise<Result> {
  try {
    return await deliver(
      db,
      room,
      candidates(room, []).filter((c) => c.player.id === id),
      send,
    );
  } catch {
    return "pending";
  }
}

// A failed Discord call never rolls back a check-in. Revisit only teams
// still ready in the active week, including verified EA-only check-ins.
export async function sweepReady(
  db: SupabaseClient,
  room: SeasonData,
  snap: Snapshot | undefined,
  league: number,
  send = sendDiscordMessage,
): Promise<Result> {
  let ids: number[] = [];
  try {
    const week = snap && weeklyBundle(room, snap, league);
    if (
      week &&
      week.year === room.seasonYear &&
      week.stage === room.currentWeek
    )
      ids = week.gameReady;
  } catch {
    /* A week transition must not suppress saved room check-ins. */
  }
  try {
    return await deliver(db, room, candidates(room, ids), send);
  } catch {
    return "pending";
  }
}
