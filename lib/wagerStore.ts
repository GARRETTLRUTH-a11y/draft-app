import type { SupabaseClient } from "@supabase/supabase-js";
import { getCache } from "@vercel/functions";
import type { SeasonData, GenesisPickMatchup } from "./season";
import { verifyThread, scanStream } from "./pvpStream";
import { thisWeek } from "./playerWeek";
import { advanceWatch } from "./pvpWatch";
import { genesisRoom, memberRelease } from "./genesisRelease";
import { syncGenesisPickSummary } from "./genesisPicks";
import { applyWager, type WagerInput, type Coach } from "./weeklyWager";
import type { WeekGame } from "./dynasty";

import { isScheduled, scheduledRoom } from "./scheduledReads";

type Row = { season_data: SeasonData; updated_at: string };
export async function readWagerRoom(db: SupabaseClient): Promise<Row | null> {
  if (isScheduled(db)) return scheduledRoom(db);
  const { data, error } = await db
    .from("seasons")
    .select("season_data,updated_at")
    .eq("id", genesisRoom)
    .maybeSingle();
  return error ? null : data;
}
export async function replace(db: SupabaseClient, row: Row, room: SeasonData) {
  const updated_at = new Date(
    Math.max(Date.now(), Date.parse(row.updated_at) + 1),
  ).toISOString();
  const { data, error } = await db
    .from("seasons")
    .update({ season_data: { ...room, wagerVersion: updated_at }, updated_at })
    .eq("id", genesisRoom)
    .eq("updated_at", row.updated_at)
    .select("updated_at")
    .maybeSingle();
  if (error) throw Error("Season update failed");
  return !!data;
}

export function finalsKey(room: SeasonData) {
  return [
    "genesis-finals",
    genesisRoom,
    room.seasonYear,
    room.currentWeek,
  ].join("/");
}

// Recheck the original quote and ticket version after every collision. A form
// left open on a second device must never undo a newer selection.
export async function commitWager(
  db: SupabaseClient,
  initial: Row,
  coach: Coach,
  input: WagerInput,
) {
  const original = initial.season_data.genesisPicks?.matchups.find(
    (m) => m.id === input.matchupId,
  );
  const games = (await getCache()
    .get(finalsKey(initial.season_data))
    .catch(() => null)) as WeekGame[] | null;
  for (let i = 0; i < 5; i++) {
    const row = i === 0 ? initial : await readWagerRoom(db);
    const match = row?.season_data.genesisPicks?.matchups.find(
      (m) => m.id === input.matchupId,
    );
    if (
      !row ||
      !match ||
      !original ||
      match.threadId !== original.threadId ||
      match.awayTeam !== original.awayTeam ||
      match.homeTeam !== original.homeTeam
    )
      return { error: "Matchup changed. Refresh the week." } as const;
    if (
      memberRelease() &&
      thisWeek(row.season_data, match) &&
      match.watch &&
      match.status === "open"
    ) {
      // Check immediately before both web and Discord submissions. A new link
      // closes the line even if the next scheduled poll has not run yet.
      try {
        const guild = await verifyThread(match);
        const stream = await scanStream(db, row.season_data, match, guild);
        if (stream) {
          const locked = advanceWatch(
            row.season_data,
            match,
            Date.now(),
            stream,
          );
          if (locked !== row.season_data && !(await replace(db, row, locked)))
            continue;
          return { error: "The stream is up. Picks are closed." } as const;
        }
      } catch {
        return {
          error: "Couldn’t verify the game thread. Try again shortly.",
        } as const;
      }
    }
    const saved = applyWager(
      row.season_data,
      coach,
      input,
      Date.now(),
      games ?? [],
    );
    if ("error" in saved) return saved;
    if (await replace(db, row, saved.data)) return saved;
  }
  return {
    error: "The league was busy. Review your pick and try again.",
  } as const;
}

function summaryVersion(m: GenesisPickMatchup) {
  return JSON.stringify([
    m.picks,
    m.status,
    m.displayLine,
    m.finalAwayScore,
    m.finalHomeScore,
    m.isGameOfWeek,
  ]);
}
// Discord is a projection of the league record. If another save wins during
// the HTTP request, repaint from the latest row before clearing the flag.
export async function syncWager(db: SupabaseClient, id: string) {
  try {
    let created: string | undefined;
    for (let i = 0; i < 5; i++) {
      const row = await readWagerRoom(db);
      const state = row?.season_data.genesisPicks;
      const match = state?.matchups.find((m) => m.id === id);
      if (!row || !state || !match || !/^\d{16,21}$/.test(match.threadId))
        return false;
      if (i === 0 && !match.pickSyncPending) return true;
      const target = {
        ...match,
        pickSummaryMessageId: match.pickSummaryMessageId || created,
      };
      if (
        target.pickSummaryMessageId &&
        !/^\d{16,21}$/.test(target.pickSummaryMessageId)
      )
        return false;
      const sent = await syncGenesisPickSummary(target);
      if (sent.warning || !sent.matchup.pickSummaryMessageId) return false;
      created = sent.matchup.pickSummaryMessageId;
      // A concurrent first POST may have returned an existing nonce. Follow up
      // with the canonical content using the returned message ID.
      if (created !== target.pickSummaryMessageId) {
        const patch = await syncGenesisPickSummary(sent.matchup, {
          createIfMissing: false,
        });
        if (patch.warning) return false;
      }
      const fresh = await readWagerRoom(db);
      const ledger = fresh?.season_data.genesisPicks;
      const current = ledger?.matchups.find((m) => m.id === id);
      if (!fresh || !ledger || !current || current.threadId !== match.threadId)
        return false;
      if (
        summaryVersion(current) !== summaryVersion(match) ||
        current.pickSummaryMessageId !== match.pickSummaryMessageId
      )
        continue;
      if (!current.pickSyncPending && current.pickSummaryMessageId === created)
        return true;
      const updated = {
        ...current,
        pickSummaryMessageId: created,
        pickSyncPending: false,
      };
      if (
        await replace(db, fresh, {
          ...fresh.season_data,
          genesisPicks: {
            ...ledger,
            matchups: ledger.matchups.map((m) => (m === current ? updated : m)),
          },
        })
      )
        return true;
    }
  } catch {
    /* Keep the pending flag for the next retry. */
  }
  return false;
}
export async function retryWager(db: SupabaseClient, id: string) {
  for (const ms of [1500, 4500]) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    if (await syncWager(db, id)) return;
  }
  console.warn("Genesis pick summary pending");
}
