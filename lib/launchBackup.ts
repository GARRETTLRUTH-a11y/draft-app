import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { get, put } from "@vercel/blob";
import { previewArchiveConfig } from "./rankArchive";
import { importBoard } from "./roomDraft";
import { genesisBankrollRows, tickets } from "./pickLedger";
import type { SeasonData } from "./season";
import { formatWeekLabel } from "./season";

type Scope = { id: string; league: number; owner: string };
type Source = {
  schema: 1;
  id: string;
  league: number;
  owner: string;
  room: SeasonData;
  draft: NonNullable<Parameters<typeof importBoard>[1]>;
  participants: { user_id: string; player_name: string; role: string }[];
  links: { user_id: string; discord_user_id: string }[];
};
const maxBytes = 8_000_000;
export const checksum = (body: string) =>
  createHash("sha256").update(body).digest("hex");

// Always fetch primary records here. Never accept a room from an overlaid
// preview, a staged class, the browser, or a draft reconstructed from players.
async function originals(admin: SupabaseClient, s: Scope): Promise<Source> {
  const { data: row, error } = await admin
    .from("seasons")
    .select("season_data")
    .eq("id", s.id)
    .eq("user_id", s.owner)
    .single();
  const room = row?.season_data as SeasonData;
  if (error || !room?.sourceDraftId) throw Error("Season unavailable");
  const [draft, people] = await Promise.all([
    admin
      .from("drafts")
      .select("draft_data")
      .eq("id", room.sourceDraftId)
      .eq("user_id", s.owner)
      .single(),
    admin
      .from("season_participants")
      .select("user_id,player_name,role")
      .eq("season_id", s.id)
      .order("user_id"),
  ]);
  if (
    draft.error ||
    !draft.data?.draft_data?.drafters?.length ||
    people.error ||
    !people.data.length
  )
    throw Error("Source incomplete");
  const { data: links, error: failure } = await admin
    .from("discord_links")
    .select("user_id,discord_user_id")
    .in(
      "user_id",
      people.data.map((p) => p.user_id),
    )
    .order("user_id");
  if (failure) throw Error("Link read failed");
  return {
    schema: 1,
    id: s.id,
    league: s.league,
    owner: s.owner,
    room,
    draft: draft.data.draft_data,
    participants: people.data,
    links,
  };
}

// Restore rehearsal is deliberately in memory. No database write or download.
export function inspectCopy(body: string, expected: string, s: Scope) {
  if (Buffer.byteLength(body) > maxBytes || checksum(body) !== expected)
    throw Error("Backup mismatch");
  const copy = JSON.parse(body) as Source;
  const room = copy.room;
  if (
    copy.schema !== 1 ||
    copy.id !== s.id ||
    copy.league !== s.league ||
    copy.owner !== s.owner ||
    !room.sourceDraftId ||
    !copy.draft.drafters?.length ||
    !copy.participants.length ||
    copy.links.some(
      (l) => !copy.participants.some((p) => p.user_id === l.user_id),
    )
  )
    throw Error("Backup scope mismatch");
  const board = importBoard(room, copy.draft);
  const games = room.genesisPicks?.matchups ?? [];
  const balances = genesisBankrollRows(room);
  if (
    balances.some(
      (r) =>
        !Number.isFinite(r.bankroll) || !Number.isFinite(r.availableBankroll),
    )
  )
    throw Error("Ledger invalid");
  return {
    season: room.seasonYear,
    stage: formatWeekLabel(room.currentWeek),
    coaches: room.players.length,
    draftPicks: board.selected.length,
    lines: games.length,
    tickets: games.flatMap(tickets).length,
    balances: balances.length,
    checkins: room.readyPlayerIdsByWeek[room.currentWeek]?.length ?? 0,
    results: room.genesisHistory?.games.length ?? 0,
    participants: copy.participants.length,
    botLinks: copy.links.length,
  };
}

export async function checkBackup(
  admin: SupabaseClient,
  s: Scope,
  create = false,
) {
  const { path, options } = previewArchiveConfig(s);
  const source = await originals(admin, s);
  const body = JSON.stringify(source),
    hash = checksum(body);
  const stats = inspectCopy(body, hash, s);
  const key = "launch/" + path.slice(0, -5) + "/" + hash + ".json";
  const read = () => get(key, { ...options, useCache: false });
  let saved = await read();
  if (!saved && create) {
    // Identical runs reuse one object. A concurrent writer can only win with
    // identical bytes, verified below. Never overwrite an existing snapshot.
    try {
      await put(key, body, {
        ...options,
        allowOverwrite: false,
        addRandomSuffix: false,
        contentType: "application/json",
      });
    } catch {
      /* Check the exact object before returning success. */
    }
    saved = await read();
  }
  if (!saved) {
    if (create) throw Error("Backup not saved");
    return { ...stats, verified: false, created: null, digest: null };
  }
  if (saved.statusCode !== 200 || saved.blob.size > maxBytes)
    throw Error("Backup unavailable");
  const bytes = await new Response(saved.stream).text();
  inspectCopy(bytes, hash, s);
  if (checksum(JSON.stringify(await originals(admin, s))) !== hash)
    throw Error("Source changed during verification");
  return {
    ...stats,
    verified: true,
    created: new Date(saved.blob.uploadedAt).toISOString(),
    digest: hash.slice(0, 12),
  };
}
