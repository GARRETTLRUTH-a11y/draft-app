import { createHash } from "node:crypto";
import { adminDB, latest, append, vault } from "./genesisStore";
import { genesisRoom } from "./genesisRelease";
import { cpuAt } from "./autopilot";
import { requireFilm, type Vault, type Voter } from "./filmBallot";
import type { SeasonData } from "./season";
const folder = "film-v1/" + genesisRoom;
export const bucket = "genesis-film-vault";
export const maxClip = 9500000;
export const hashFilm = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");
export const pathFor = (id: string) => genesisRoom + "/" + id + ".mp4";
export async function privateFilm(create = false) {
  const db = adminDB();
  const info = await db.storage.getBucket(bucket);
  if (!info.data && create)
    await db.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: maxClip,
      allowedMimeTypes: ["video/mp4"],
    });
  requireFilm(
    (info.data ?? (await db.storage.getBucket(bucket)).data)?.public === false,
    "Private film storage is unavailable.",
  );
  return db.storage.from(bucket);
}
export async function ledger() {
  const db = adminDB();
  requireFilm(
    (await db.storage.getBucket(vault)).data?.public === false,
    "Private ledger unavailable.",
  );
  const r = await latest<Vault>(db, folder);
  return {
    version: r.version,
    state: r.value ?? ({ clips: [], ballots: [] } as Vault),
  };
}
export async function editFilm<T>(fn: (s: Vault) => T) {
  for (let i = 0; i < 6; i++) {
    const { state, version } = await ledger();
    const result = fn(state);
    if (await append(adminDB(), folder, version, state)) return result;
    await new Promise((r) => setTimeout(r, 60 + Math.random() * 240));
  }
  throw Error("Concurrent changes");
}
// Delivery needs the league clock and publication markers only. Voting
// and eligibility still load the full roster via filmRoom.
type DeliveryClock = Pick<SeasonData, "seasonYear" | "currentWeek"> & {
  weekDeliveries?: Record<string, string>;
};
export async function deliveryClock(): Promise<DeliveryClock> {
  const { data, error } = await adminDB().from("seasons")
    .select("year:season_data->seasonYear,week:season_data->currentWeek,posts:season_data->weekDeliveries")
    .eq("id", genesisRoom).single();
  if (error || !Number.isInteger(data?.year) || !Number.isInteger(data?.week))
    return filmRoom();
  return { seasonYear: data!.year as number, currentWeek: data!.week as number,
    weekDeliveries: data!.posts as DeliveryClock["weekDeliveries"] };
}

export async function filmRoom() {
  const { data } = await adminDB()
    .from("seasons")
    .select("season_data")
    .eq("id", genesisRoom)
    .single();
  requireFilm(data?.season_data, "Genesis is unavailable.");
  return data.season_data as SeasonData;
}
export function active(room: SeasonData, name?: string): Voter | undefined {
  const p = room.players.filter((p) => p.name === name && p.team);
  if (
    p.length !== 1 ||
    room.players.filter((t) => t.team === p[0].team).length !== 1 ||
    cpuAt(room, p[0].team, room.currentWeek)
  )
    return;
  return { name: p[0].name, id: p[0].id, team: p[0].team! };
}
export async function clipBytes(id: string, expected: string) {
  requireFilm(/^[a-f0-9]{32}$/.test(id), "Check the upload ID.");
  const store = await privateFilm();
  const { data } = await store.download(pathFor(id));
  requireFilm(
    data && data.size > 32 && data.size <= maxClip,
    "Upload a playable MP4 under 9.5 MB.",
  );
  const bytes = Buffer.from(await data.arrayBuffer());
  requireFilm(
    bytes.toString("ascii", 4, 8) === "ftyp" &&
      bytes.includes(Buffer.from("moov")) &&
      bytes.includes(Buffer.from("mdat")) &&
      bytes.includes(Buffer.from("avc1")) &&
      hashFilm(bytes) === expected,
    "Use an H.264 MP4 and verify the transfer.",
  );
  return data;
}
export async function filmSummary(year: number, week: number) {
  const { state } = await ledger();
  const b = state.ballots
    .filter(
      (b) =>
        b.approved &&
        !b.round &&
        b.season === year &&
        b.week < week &&
        b.announced &&
        b.winner,
    )
    .sort((a, b) => b.week - a.week)[0];
  const c = b && state.clips.find((c) => c.id === b.winner && !c.rejected);
  return c
    ? "**🏆 Play of the Week · Week " +
        b.week +
        "**\n" +
        [c.team, c.player, c.title].filter(Boolean).join(" · ") +
        "\n[Watch the winning play](<https://genesiscfb.vercel.app/film-vault?play=" +
        c.id +
        ">)"
    : "";
}
