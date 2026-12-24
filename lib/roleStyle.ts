import { GENESIS_ROLE_ID } from "./discordPvpThreads";
import {
  roleSchool,
  roleWarnings,
  validId,
  type Directory,
  type Role,
} from "./teamRoles";
import { schoolRole } from "./schoolRoles";

export const techTeams = ["Georgia Tech", "Virginia Tech"];
const extras = [17, 43, 44].reduce(
  (mask, n) => mask | (BigInt(1) << BigInt(n)),
  BigInt(0),
);
export type Receipt = { school: string; icon: string };
export function inspectStyle(
  role: Role,
  d: Directory,
  all: boolean,
  prior?: Receipt,
) {
  const school = roleSchool(role.name);
  if (
    !school ||
    !validId(role.id) ||
    role.id === d.guild ||
    role.id === GENESIS_ROLE_ID
  )
    return;
  const clean = all || techTeams.includes(school);
  const safePermissions = /^\d+$/.test(role.permissions)
    ? String(BigInt(role.permissions) & ~extras)
    : role.permissions;
  const blocked = roleWarnings({ ...role, permissions: safePermissions }, d);
  if (!d.manage || !(role.position < d.top))
    blocked.push("Bot hierarchy or permissions");
  const { colors, hoist, mentionable } = schoolRole(school);
  const permissions =
    clean && safePermissions !== role.permissions ? safePermissions : undefined;
  const patch = {
    colors,
    hoist,
    mentionable,
    ...(permissions === undefined ? {} : { permissions }),
  };
  const iconOk =
    !!role.icon && prior?.school === school && prior.icon === role.icon;
  const displayOk =
    (role.colors?.primary_color ?? role.color) === colors.primary_color &&
    role.colors?.secondary_color == null &&
    role.colors?.tertiary_color == null &&
    role.hoist === hoist &&
    role.mentionable === mentionable;
  return {
    school,
    role,
    blocked,
    patch,
    iconOk,
    displayOk,
    extras: safePermissions !== role.permissions,
    done: iconOk && displayOk && permissions === undefined,
  };
}
export type StyleRow = NonNullable<ReturnType<typeof inspectStyle>>;
export async function patchStyle(guild: string, row: StyleRow, icon?: string) {
  if (
    row.blocked.length ||
    row.done ||
    !validId(guild) ||
    !validId(row.role.id) ||
    (!icon && !row.iconOk)
  )
    throw Error();
  const r = await fetch(
    "https://discord.com/api/v10/guilds/" + guild + "/roles/" + row.role.id,
    {
      method: "PATCH",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        "Content-Type": "application/json",
        "X-Audit-Log-Reason": encodeURIComponent(
          "Genesis commissioner • Team colors, logos and role settings",
        ),
      },
      body: JSON.stringify({
        ...row.patch,
        ...(icon
          ? { icon, ...(row.role.unicode_emoji ? { unicode_emoji: null } : {}) }
          : {}),
      }),
    },
  );
  const result = await r.json().catch(() => null);
  const limited = r.status === 429;
  const reset = Number(
    (limited ? (r.headers.get("retry-after") ?? result?.retry_after) : null) ??
      r.headers.get("x-ratelimit-reset-after"),
  );
  const delay =
    limited || r.headers.get("x-ratelimit-remaining") === "0"
      ? (reset > 0 && Number.isFinite(reset) ? Math.ceil(1000 * reset) : 5000) +
        250
      : 0;
  if (limited) return { delay };
  if (
    !r.ok ||
    result?.id !== row.role.id ||
    result.name !== row.role.name ||
    !result.icon ||
    result.permissions !== (row.patch.permissions ?? row.role.permissions)
  )
    return {
      delay,
      error:
        "Discord " +
        r.status +
        " " +
        Object.keys(result?.errors ?? {}).join(", "),
    };
  return { delay, receipt: { school: row.school, icon: String(result.icon) } };
}
