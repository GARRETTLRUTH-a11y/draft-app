import type { SupabaseClient } from "@supabase/supabase-js";
import type { SeasonData } from "./season";
import { teamConferenceWithOverrides } from "./cfbTeams";
import { cpuAt } from "./autopilot";
import { genesisRoom } from "./genesisRelease";

type Entry = [
  string,
  string,
  string,
  "PS" | "Xbox",
  "Central" | "Eastern" | "Pacific",
  ...string[],
];
const key = (v: string) => v.trim().toLowerCase().replace(/\s+/g, "");
export function directory(
  room: SeasonData,
  handles: Map<number, string>,
  raw = process.env.GENESIS_COACH_DIRECTORY,
) {
  const list: Entry[] = JSON.parse(raw || "[]");
  if (
    !Array.isArray(list) ||
    !list.length ||
    list.some(
      (r) =>
        !Array.isArray(r) ||
        r.length < 5 ||
        r.some((v) => typeof v !== "string" || !v.trim()) ||
        !["Xbox", "PS"].includes(r[3]) ||
        !["Central", "Eastern", "Pacific"].includes(r[4]),
    )
  )
    throw Error("Directory unavailable");
  const active = room.players.filter((p) => p.team?.trim());
  const matches = active.map((p) => {
    const discord = handles.get(p.id);
    const ids = list.filter(
      ([nickname, user, tag, , , ...aliases]) =>
        (discord && key(discord) === key(user)) ||
        [nickname, user, tag, ...aliases].some((n) => key(n) === key(p.name)),
    );
    return ids.length === 1 ? ids[0] : null;
  });
  const rows = active
    .map((p, i) => {
      const team = p.team!;
      const match = matches[i];
      const entry =
        match && matches.filter((m) => m === match).length === 1 ? match : null;
      return {
        team,
        name: p.name,
        conference:
          teamConferenceWithOverrides(team, room.teamConferenceOverrides) ?? "",
        cpu: cpuAt(room, team, room.currentWeek),
        discord: handles.get(p.id) || entry?.[1] || null,
        tag: entry?.[2] ?? null,
        platform: entry?.[3] ?? null,
        zone: entry?.[4] ?? null,
      };
    })
    .sort((a, b) => a.team.localeCompare(b.team));
  return { year: room.seasonYear, rows };
}
export type Directory = ReturnType<typeof directory>;
export async function liveDirectory(db: SupabaseClient, room: SeasonData) {
  const { data: members, error } = await db
    .from("season_participants")
    .select("user_id,player_name")
    .eq("season_id", genesisRoom);
  if (error) throw Error("Roster unavailable");
  const handles = new Map<number, string>();
  if (members?.length) {
    const { data: links, error: problem } = await db
      .from("discord_links")
      .select("user_id,discord_username")
      .in(
        "user_id",
        members.map((m) => m.user_id),
      );
    if (problem) throw Error("Discord unavailable");
    for (const p of room.players) {
      const matches = members.filter((m) => m.player_name === p.name);
      if (
        matches.length !== 1 ||
        room.players.filter((x) => x.name === p.name).length !== 1
      )
        continue;
      const uid = matches[0].user_id;
      if (!uid || members.filter((m) => m.user_id === uid).length !== 1)
        continue;
      const records = links?.filter((l) => l.user_id === uid);
      if (records?.length !== 1) continue;
      const handle = records[0].discord_username;
      if (typeof handle === "string" && handle.trim())
        handles.set(p.id, handle.trim());
    }
  }
  return directory(room, handles);
}
