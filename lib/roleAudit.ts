import { readDiscord } from "./pvpStream";
import { roleSchool, validId, lookup, type Directory } from "./teamRoles";
import { teamKey } from "./dynasty";
import type { SeasonData } from "./season";

export const replacements = [
  "Colorado State",
  "Fresno State",
  "South Florida",
  "Boise State",
];
type Channel = { permission_overwrites?: { id: string }[] };
export async function dependencies(d: Directory) {
  const path = "/guilds/" + d.guild;
  const [counts, channels, emojis] = await Promise.all([
    readDiscord(path + "/roles/member-counts").catch(
      () => null,
    ) as Promise<Record<string, number> | null>,
    readDiscord(path + "/channels").catch(() => null) as Promise<
      Channel[] | null
    >,
    readDiscord(path + "/emojis").catch(() => null) as Promise<
      { roles?: string[] }[] | null
    >,
  ]);
  const validCounts =
    counts &&
    Object.keys(counts).some(
      (id) => validId(id) && d.roles.some((r) => r.id === id) && counts[id] > 0,
    );
  return (id: string) => ({
    members: validCounts ? (counts[id] ?? 0) : null,
    channels: Array.isArray(channels)
      ? channels.filter((c) =>
          c.permission_overwrites?.some((p) => p.id === id),
        ).length
      : null,
    emojis: Array.isArray(emojis)
      ? emojis.filter((e) => e.roles?.includes(id)).length
      : null,
  });
}
export function auditRoles(
  room: SeasonData,
  d: Directory,
  usage: Awaited<ReturnType<typeof dependencies>>,
) {
  const map = Object.entries(room.discordTeamRoleIds ?? {});
  return replacements.map((school) => {
    const key = teamKey(school);
    const mapped = map.filter(([k]) => teamKey(k) === key);
    return {
      school,
      active: room.players.some((p) => teamKey(p.team) === key),
      issue: lookup(room, school, d).issue ?? "ready",
      mapped: mapped.map(
        ([, id]) => d.roles.find((r) => r.id === id)?.name ?? "obsolete",
      ),
      candidates: d.roles
        .filter((r) => roleSchool(r.name) === school)
        .map((r) => ({
          label: r.name,
          editable: d.manage && r.position < d.top && !r.managed && !r.tags,
          refs: map.filter(([, id]) => id === r.id).map(([k]) => k),
          ...usage(r.id),
        })),
    };
  });
}
