import { readProfile } from "./contactEdits";
import { teamKey } from "./dynasty";
import { connectDynasty } from "./readDynasty";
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
  ea = new Map<string, string>(),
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
    const tagName = ea.get(teamKey(p.team));
    const same = (x: string, y: string) => {
      const clean = (s: string) => key(s).replace(/[^a-z0-9]/g, "");
      return (
        key(x) === key(y) || (clean(x).length >= 4 && clean(x) === clean(y))
      );
    };
    const ids = list.filter(
      ([nickname, user, tag, , , ...aliases]) =>
        (discord && same(discord, user)) ||
        (tagName && same(tagName, tag)) ||
        [nickname, user, tag, ...aliases].some((n) => same(n, p.name)),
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
        id: p.id,
        name: p.name,
        conference:
          teamConferenceWithOverrides(team, room.teamConferenceOverrides) ?? "",
        cpu: cpuAt(room, team, room.currentWeek),
        discord: handles.get(p.id) || entry?.[1] || null,
        tag: entry?.[2] ?? null,
        dynastyName: entry ? null : ea.get(teamKey(team)) || null,
        platform: entry?.[3] ?? null,
        zone: entry?.[4] ?? null,
        ...readProfile(room, p.id),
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
  const ea = new Map<string, string>();
  try {
    const league = Number(process.env.GENESIS_LEAGUE_ID);
    const source = await connectDynasty(
      league,
      process.env.DYNASTY_API_KEY!.trim(),
    );
    const current = await source.api.listMembers({ period: "current" });
    if (
      current.league_id === league &&
      current.data_version === source.league.data_version &&
      current.period.id === source.league.data.current_period?.id &&
      current.period.season === room.seasonYear
    ) {
      const users = current.data.filter(
        (m) => m.user_id >= 0 && key(m.user_name) !== "pc-sync-01",
      );
      for (const m of users) {
        const k = teamKey(m.team_name);
        if (
          k &&
          users.filter(
            (u) => teamKey(u.team_name) === k || u.user_id === m.user_id,
          ).length === 1
        )
          ea.set(k, m.user_name);
      }
    }
  } catch {
    /* Directory still works during Dynasty outages. */
  }
  return directory(room, handles, undefined, ea);
}
