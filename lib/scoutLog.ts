import type { WarData } from "./warRoom";
import type { Scout } from "./scoutModel";
import { latest, append } from "./genesisStore";
import type { SupabaseClient } from "@supabase/supabase-js";
export type Entry = {
  name: string;
  pos: string;
  stars: number;
  week: string;
  talent: number;
  acquisition: number;
  valueScore: number;
  school?: string;
  dev?: string;
  ovr?: number;
  tag?: string;
  pt?: string;
  personal: boolean;
  arch: string;
};
export type Log = Record<number, Entry>;
export function updateLog(log: Log, rows: Scout[], d: WarData) {
  if (d.stale) return log;
  const next = { ...log };
  for (const r of rows) {
    const personal = !!(r.pin || d.notes.cards?.[r.id]);
    const old = log[r.id];
    if (old?.school || (old && !personal)) continue;
    const { name, pos, stars, talent, acquisition, valueScore } = r;
    const entry = {
      name,
      pos,
      arch: r.archetype,
      stars,
      talent,
      acquisition,
      valueScore,
      personal,
      tag: r.card.tag,
      pt: r.card.pt,
    };
    next[r.id] = {
      ...entry,
      week:
        old &&
        old.personal === personal &&
        old.talent === talent &&
        old.acquisition === acquisition &&
        old.valueScore === valueScore
          ? old.week
          : d.label,
    };
  }
  for (const [id, v] of Object.entries(d.signedResults || {})) {
    const item = next[+id];
    if (item && v.name === item.name)
      next[+id] = { ...item, school: v.school, dev: v.dev || item.dev };
  }
  return next;
}
export function freshmen(log: Log, players: WarData["freshmen"]) {
  const next = { ...log };
  const records = Object.entries(log).filter(
    ([, r]) => r.school?.trim().toLowerCase() === "baylor" && !r.ovr,
  );
  for (const [id, r] of records) {
    const match = players?.filter((p) => p.name === r.name && p.pos === r.pos);
    if (
      match?.length === 1 &&
      records.filter(([, x]) => x.name === r.name && x.pos === r.pos).length ===
        1
    )
      next[+id] = { ...r, ovr: match[0].ovr, dev: r.dev || match[0].dev };
  }
  return next;
}
export async function recordClass(
  db: SupabaseClient,
  path: string,
  merge: (old: Log) => Log,
) {
  const key = path + "-scouting";
  for (let i = 0; i < 2; i++) {
    const stored = await latest<Log>(db, key);
    const log = stored.value ?? {};
    const next = merge(log);
    if (
      JSON.stringify(log) === JSON.stringify(next) ||
      (await append(db, key, stored.version, next))
    )
      return next;
  }
  throw Error("Retry history sync");
}
