import { cpuAt } from "./autopilot";
import { CFB_TEAMS } from "./cfbTeams";
import { teamKey } from "./dynasty";
import type { SeasonData } from "./season";
import { lookup, roleSchool, type Role } from "./teamRoles";

// Include schools without a role in the match so Florida never replaces
// just the first word of an unmapped Florida State.
const labels = [
  ...CFB_TEAMS.map((t) => t.name),
  "North Carolina State",
  "NC St",
  "Michigan St",
  "Florida St",
  "Mississippi St",
  "Cal",
  "UNC",
  "USF",
  "JMU",
  "FAU",
  "ECU",
  "Miami OH",
  "Sam Houston State",
  "Southern Mississippi",
]
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const school = new RegExp(
  "(?:https?://[^\\s<>]+|<[^>\\n]+>|\x60[^\x60\\n]+\x60)|(?<![\\p{L}\\p{N}@])@?(" +
    labels.join("|") +
    ")(?![\\p{L}\\p{N}])",
  "gu",
);

export function weeklyRoles(
  room: Pick<SeasonData, "discordTeamRoleIds"> & {
    players?: { team?: string | null }[];
    seasonYear?: number;
    currentWeek?: number;
    cpuTerms?: SeasonData["cpuTerms"];
  },
  guild: string,
  roles: Role[],
) {
  const key = (label: string) => teamKey(roleSchool(label) ?? label);
  const coached = new Set(
    room.players?.map((p) => key(p.team ?? "")).filter(Boolean),
  );
  const directory = { guild, roles, top: 0, manage: false };
  const tags = new Map<string, string>();
  const names = new Map<string, string>();
  for (const { name } of CFB_TEAMS) {
    const { role } = lookup(room, name, directory);
    if (!role) continue;
    const tag = "<@&" + role.id + ">";
    tags.set(teamKey(name), tag);
    names.set(tag, "@" + role.name);
  }
  return {
    mention: (text: string, recap = false) =>
      text.replace(school, (raw, label?: string) => {
        if (!label) return raw;
        const id = key(label);
        const autopilot =
          room.seasonYear != null &&
          room.currentWeek != null &&
          cpuAt(
            { seasonYear: room.seasonYear, cpuTerms: room.cpuTerms },
            roleSchool(label) ?? label,
            room.currentWeek - (recap ? 1 : 0),
          );
        // Former coaches' schools can still have Discord roles.
        if (
          (autopilot && id !== "houston") ||
          (coached.size && !coached.has(id))
        )
          return "**" + label + "**";
        return tags.get(id) ?? raw;
      }),
    display: (text: string) =>
      text.replace(/<@&\d+>/g, (tag) => names.get(tag) ?? tag),
  };
}
