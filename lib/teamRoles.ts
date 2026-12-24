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
    manage: grants.some((r) => has(r.permissions, [3, 28])),
  };
}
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
    ids.length ? r.id === ids[0][1] : teamKey(r.name) === key,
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
  const name = teamKey(role.name);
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
    role.managed !== false ||
    role.tags ||
    !/^\d+$/.test(role.permissions) ||
    has(
      role.permissions,
      [
        1, 2, 3, 4, 5, 7, 13, 17, 19, 22, 23, 24, 27, 28, 29, 30, 33, 34, 40,
        41, 43, 44, 50, 52,
      ],
    ) ||
    (name !== key && !alias)
  )
    return { issue: "protected" } as const;
  return {
    role,
    issue: !d.manage
      ? "permission"
      : !(role.position < d.top)
        ? "hierarchy"
        : undefined,
  } as const;
}
