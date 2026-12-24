import { CFB_TEAMS } from "./cfbTeams";
import { teamKey } from "./dynasty";
import { GENESIS_ROLE_ID } from "./discordPvpThreads";
import type { SeasonData } from "./season";

export type Role = {
  id: string;
  name: string;
  permissions: string;
  position: number;
  managed: boolean;
  tags?: unknown;
  icon?: string | null;
  unicode_emoji?: string | null;
  color?: number;
  colors?: {
    primary_color: number;
    secondary_color: number | null;
    tertiary_color: number | null;
  };
  hoist?: boolean;
  mentionable?: boolean;
};
export type Member = {
  user: { id: string; bot?: boolean };
  roles: string[];
  pending?: boolean;
};
export type Directory = {
  guild: string;
  roles: Role[];
  top: number;
  manage: boolean;
  botPermissions?: string;
};
export const validId = (v: unknown): v is string =>
  typeof v === "string" && /^[1-9]\d{15,20}$/.test(v);
function has(bits: string, positions: number[]) {
  return positions.some(
    (p) => (BigInt(bits) & (BigInt(1) << BigInt(p))) !== BigInt(0),
  );
}
export function directory(
  guild: string,
  roles: Role[],
  bot: Member,
  id: string,
): Directory {
  if (
    !validId(guild) ||
    !validId(id) ||
    bot.user.id !== id ||
    !bot.user.bot ||
    !roles.some((r) => r.id === GENESIS_ROLE_ID) ||
    !roles.some((r) => r.id === guild)
  )
    throw Error("Could not verify the Genesis bot");
  const grants = roles.filter(
    (r) => r.id === guild || bot.roles.includes(r.id),
  );
  return {
    guild,
    roles,
    top: Math.max(...grants.map((r) => r.position)),
    botPermissions: String(
      grants.reduce((bits, r) => bits | BigInt(r.permissions), BigInt(0)),
    ),
    manage: grants.some((r) => has(r.permissions, [3, 28])),
  };
}
export const elevated: Record<number, string> = {
  1: "Kick Members",
  2: "Ban Members",
  3: "Administrator",
  4: "Manage Channels",
  5: "Manage Server",
  7: "View Audit Log",
  13: "Manage Messages",
  17: "Mention Everyone",
  19: "View Server Insights",
  22: "Mute Members",
  23: "Deafen Members",
  24: "Move Members",
  27: "Manage Nicknames",
  28: "Manage Roles",
  29: "Manage Webhooks",
  30: "Manage Expressions",
  33: "Manage Events",
  34: "Manage Threads",
  40: "Moderate Members",
  41: "View Monetization Analytics",
  43: "Create Expressions",
  44: "Create Events",
  50: "Use External Apps",
  51: "Pin Messages",
  52: "Bypass Slowmode",
};
export function roleWarnings(role: Role, d: Directory) {
  if (role.managed !== false || role.tags) return ["Managed Discord role"];
  if (!/^\d+$/.test(role.permissions)) return ["Unknown permissions"];
  const everyone = d.roles.find((r) => r.id === d.guild)?.permissions ?? "0";
  return Object.keys(elevated)
    .map(Number)
    .filter(
      (p) =>
        has(role.permissions, [p]) &&
        // Some older school roles mirror ordinary server defaults. Only disregard
        // creation and external-app permissions already available to every member.
        !([43, 44, 50].includes(p) && has(everyone, [p])),
    )
    .map((p) => elevated[p]);
}
// Exact school labels used in the league's Discord server.
const roleSchools = new Map(CFB_TEAMS.map((t) => [teamKey(t.name), t.name]));
for (const [label, school] of Object.entries({
  ecu: "East Carolina",
  fau: "Florida Atlantic",
  jmu: "James Madison",
  samhoustonstate: "Sam Houston",
  southernmississippi: "Southern Miss",
  uofohio: "Ohio",
  usf: "South Florida",
}))
  roleSchools.set(label, school);
export const roleSchool = (name: string) => roleSchools.get(teamKey(name));
// Treat the commissioner's explicit map as authoritative. An absent mapping
// can only fall back to a unique, exact school name.
export function lookup(
  room: Pick<SeasonData, "discordTeamRoleIds">,
  team: string,
  d: Directory,
) {
  const key = teamKey(team);
  const mapped = Object.entries(room.discordTeamRoleIds ?? {}).filter(
    ([, v]) => !!v,
  );
  const ids = mapped.filter(([name]) => teamKey(name) === key);
  if (!key || !CFB_TEAMS.some((t) => teamKey(t.name) === key) || ids.length > 1)
    return { issue: "mapping" } as const;
  const choices = d.roles.filter((r) =>
    ids.length ? r.id === ids[0][1] : teamKey(roleSchool(r.name)) === key,
  );
  if (!choices.length)
    return { issue: ids.length ? "mapping" : "missing" } as const;
  const role = choices[0];
  if (
    choices.length !== 1 ||
    !validId(role.id) ||
    mapped.some(([name, id]) => id === role.id && teamKey(name) !== key)
  )
    return { issue: "mapping" } as const;
  // These abbreviations are valid only for IDs explicitly mapped by the commissioner.
  const name = teamKey(roleSchool(role.name) ?? role.name);
  const alias =
    ids.length > 0 &&
    ((key === "virginiatech" &&
      ["vt", "vatech", "vtech", "virginiatechhokies", "hokies"].includes(
        name,
      )) ||
      (key === "georgiatech" &&
        [
          "gt",
          "gatech",
          "gtech",
          "georgiatechyellowjackets",
          "yellowjackets",
        ].includes(name)));
  // Never use a league-wide, elevated, managed or unrelated role.
  if (
    role.id === d.guild ||
    role.id === GENESIS_ROLE_ID ||
    (name !== key && !alias)
  )
    return { issue: "protected", detail: "Check Discord role name" } as const;
  const warnings = roleWarnings(role, d);
  if (warnings.length)
    return {
      issue: "protected",
      detail: "Review " + warnings.join(", "),
    } as const;
  return {
    role,
    issue: !d.manage
      ? "permission"
      : !(role.position < d.top)
        ? "hierarchy"
        : undefined,
  } as const;
}
