import type { SupabaseClient } from "@supabase/supabase-js";
import { CFB_ITEMS } from "./cfbTeams";
import { createSeasonDataFromDraft, type SeasonData } from "./season";
import { teamKey } from "./dynasty";

export type Board = {
  title: string;
  source: "Original draft" | "Season roster" | "New draft";
  order: { id: number; name: string; tickets: number; missed: number }[];
  pool: string[];
  selected: string[];
  seconds: number;
  deadline: number | null;
  paused: boolean;
  left: number | null;
  sealed: boolean;
};
type Raw = {
  draftTitle?: string;
  drafters?: {
    id: number;
    name: string;
    lotteryTickets?: number;
    missedPicks?: number;
  }[];
  picks?: { drafter: string; item: { name: string } }[];
  availableItems?: { name: string }[];
  pickTimeLimitSeconds?: number | null;
  isPaused?: boolean;
};
export function importBoard(room: SeasonData, raw?: Raw): Board {
  const order = (raw?.drafters ?? room.players).map((p) => ({
    id: p.id,
    name: p.name,
    tickets: Math.max(
      1,
      Number("lotteryTickets" in p && p.lotteryTickets) || 1,
    ),
    missed: Number("missedPicks" in p && p.missedPicks) || 0,
  }));
  const selected = raw
    ? (raw.picks ?? []).map((p) => p.item.name)
    : room.players.map((p) => p.team || "");
  const pool = Array.from(
    new Set(
      [
        ...selected,
        ...(raw?.availableItems ?? CFB_ITEMS).map((i) => i.name),
      ].filter(Boolean),
    ),
  );
  if (
    !order.length ||
    new Set(order.map((p) => p.name)).size !== order.length ||
    new Set(order.map((p) => p.id)).size !== order.length ||
    selected.length > order.length ||
    raw?.picks?.some((p, i) => p.drafter !== order[i]?.name) ||
    new Set(selected.filter(Boolean).map(teamKey)).size !==
      selected.filter(Boolean).length
  )
    throw Error("Check draft order or duplicate selections.");
  return {
    title: raw?.draftTitle || room.seasonTitle,
    source: raw ? "Original draft" : "Season roster",
    order,
    pool,
    selected,
    seconds: raw?.pickTimeLimitSeconds || 0,
    deadline: null,
    paused: !!raw?.isPaused,
    left: null,
    sealed: false,
  };
}
export async function loadBoard(
  admin: SupabaseClient,
  owner: string,
  room: SeasonData,
) {
  const linked = room.sourceDraftId;
  if (linked && owner) {
    const { data, error } = await admin
      .from("drafts")
      .select("draft_data")
      .eq("id", linked)
      .eq("user_id", owner)
      .maybeSingle();
    if (!error && data?.draft_data?.drafters?.length) {
      try {
        return importBoard(room, data.draft_data);
      } catch {
        /* Keep original picks untouched when the saved order is inconsistent. */
      }
    }
  }
  return importBoard(room);
}
export function handoff(b: Board, year: number) {
  if (b.selected.length !== b.order.length || b.selected.some((t) => !t))
    throw Error("Complete the board first.");
  const season = createSeasonDataFromDraft(b.title, "preview", {
    drafters: b.order,
    picks: b.selected.map((name, i) => ({
      drafter: b.order[i].name,
      item: { name },
    })),
  });
  return { ...season, seasonYear: year + 1 };
}
export function draftMove(
  original: Board,
  room: SeasonData,
  action: string,
  value: string,
  now = Date.now(),
  random = Math.random,
) {
  const b = structuredClone(original);
  const i = b.selected.length;
  const fail = () => {
    throw Error("Check the draft order, clock and team availability.");
  };
  if (action === "newDraft") {
    const seconds = Number(value);
    if (
      ![0, 60, 120, 300, 600, 1800, 3600, 14400, 43200, 86400].includes(seconds)
    )
      return fail();
    const next = importBoard(room);
    next.order = next.order.map((p) => ({
      ...p,
      tickets: b.order.find((d) => d.name === p.name)?.tickets || 1,
    }));
    return {
      ...next,
      source: "New draft" as const,
      title: "Genesis · " + (room.seasonYear + 1),
      pool: CFB_ITEMS.map((t) => t.name),
      selected: [],
      seconds,
      paused: true,
    };
  }
  if (action === "unseal") return { ...b, sealed: false };
  if (b.sealed) return fail();
  const restart = () => {
    b.left = null;
    b.deadline =
      b.seconds && !b.paused && b.selected.length < b.order.length
        ? now + 1000 * b.seconds
        : null;
  };
  if (action === "stageRoster") {
    handoff(b, room.seasonYear);
    b.sealed = true;
    return b;
  }
  if (action === "undo") {
    if (!i || b.source === "Season roster") return fail();
    b.selected.pop();
    restart();
    return b;
  }
  if (!b.order[i]) return fail();
  if (action === "lottery" && i === 0 && b.paused) {
    const entries = b.order.splice(0);
    while (entries.length) {
      let x = random() * entries.reduce((s, p) => s + p.tickets, 0);
      const idx = entries.findIndex((p) => (x -= p.tickets) < 0);
      b.order.push(...entries.splice(idx, 1));
    }
  } else if (action === "tickets" && i === 0 && b.paused) {
    const [index, tickets] = value.split("/").map(Number);
    if (
      !b.order[index] ||
      !Number.isInteger(tickets) ||
      tickets < 1 ||
      tickets > 999
    )
      return fail();
    b.order[index].tickets = tickets;
  } else if (action === "pause") {
    b.paused = !b.paused;
    if (b.paused) {
      b.left = b.deadline ? Math.max(0, b.deadline - now) : null;
      b.deadline = null;
    } else {
      b.deadline = b.seconds ? now + (b.left ?? 1000 * b.seconds) : null;
      b.left = null;
    }
  } else if (action === "skip" && !b.paused) {
    const [p] = b.order.splice(i, 1);
    p.missed++;
    b.order.splice(p.missed >= 3 ? b.order.length : i + 1, 0, p);
    restart();
  } else if (
    action === "select" &&
    !b.paused &&
    b.pool.includes(value) &&
    !b.selected.some((t) => teamKey(t) === teamKey(value))
  ) {
    b.selected.push(value);
    restart();
  } else return fail();
  return b;
}
