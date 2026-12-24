import { GENESIS_ROLE_ID } from "./discordPvpThreads";
import {
  elevated,
  roleSchool,
  roleWarnings,
  validId,
  type Directory,
  type Role,
} from "./teamRoles";
import { schoolRole } from "./schoolRoles";

export const techTeams = ["Georgia Tech", "Virginia Tech"];
const mask = (bits: number[]) =>
  bits.reduce((mask, n) => mask | (BigInt(1) << BigInt(n)), BigInt(0));
const extras = mask([17, 43, 44]);
const legacyStaff = mask([
  1, 2, 4, 5, 7, 13, 22, 23, 24, 27, 28, 29, 30, 34, 40,
]);
export function botGaps(d: Directory) {
  const grants = BigInt(d.botPermissions ?? "0");
  return (grants & mask([3])) !== BigInt(0)
    ? []
    : [17, 43, 44]
        .filter((p) => (grants & mask([p])) === BigInt(0))
        .map((p) => elevated[p]);
}
export type Receipt = { school: string; icon: string };
export function inspectStyle(
  role: Role,
  d: Directory,
  all: boolean,
  prior?: Receipt,
  staff = false,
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
  const legacy =
    school === "Colorado State" || school === "South Florida"
      ? legacyStaff
      : school === "Fresno State"
        ? mask([22])
        : BigInt(0);
  const remove = extras | (staff && all ? legacy : BigInt(0));
  const safePermissions = /^\d+$/.test(role.permissions)
    ? String(BigInt(role.permissions) & ~remove)
    : role.permissions;
  const staffFlags = roleWarnings(
    {
      ...role,
      permissions: /^\d+$/.test(role.permissions)
        ? String(BigInt(role.permissions) & ~extras)
        : role.permissions,
    },
    d,
  );
  const blocked = roleWarnings(
    {
      ...role,
      permissions: /^\d+$/.test(role.permissions)
        ? String(BigInt(role.permissions) & ~(extras | legacy))
        : role.permissions,
    },
    d,
  );
  if (!d.manage || !(role.position < d.top))
    blocked.push("Bot hierarchy or permissions");
  const { colors, hoist, mentionable } = schoolRole(school);
  const permissions =
    clean && safePermissions !== role.permissions ? safePermissions : undefined;
  const bot = BigInt(d.botPermissions ?? "0");
  const missingBits =
    permissions === undefined || (bot & mask([3])) !== BigInt(0)
      ? "0"
      : String((BigInt(role.permissions) ^ BigInt(permissions)) & ~bot);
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
    missingBits,
    blocked,
    staffFlags,
    patch,
    iconOk,
    displayOk,
    extras:
      /^\d+$/.test(role.permissions) &&
      (BigInt(role.permissions) & extras) !== BigInt(0),
    done: iconOk && displayOk && permissions === undefined,
  };
}
export type StyleRow = NonNullable<ReturnType<typeof inspectStyle>>;
// Keep every bit outside the bot's own permission set unchanged. A role
// remains protected by lookup until all unsafe grants are actually gone.
export function authorizedStyle(row: StyleRow) {
  const requested = row.patch.permissions;
  if (requested === undefined || row.missingBits === "0") return row;
  const permissions = String(BigInt(requested) | BigInt(row.missingBits));
  return {
    ...row,
    patch: {
      ...row.patch,
      permissions:
        permissions === row.role.permissions ? undefined : permissions,
    },
  };
}
export function cleanupCounts(rows: StyleRow[]) {
  return [17, 43, 44].map((bit) => ({
    name: elevated[bit],
    count: rows.filter(
      ({ role }) =>
        /^\d+$/.test(role.permissions) &&
        (BigInt(role.permissions) & mask([bit])) !== BigInt(0),
    ).length,
  }));
}
export async function patchStyle(guild: string, row: StyleRow, icon?: string) {
  if (
    row.blocked.length ||
    row.done ||
    (row.iconOk &&
      row.displayOk &&
      (row.patch.permissions === undefined ||
        row.patch.permissions !== authorizedStyle(row).patch.permissions)) ||
    !validId(guild) ||
    !validId(row.role.id) ||
    (!icon && !row.iconOk)
  )
    throw Error();
  // Cosmetic writes never submit permission bits. Confirm the icon against
  // a fresh guild read before making a separate, scoped permissions change.
  const cleanup = row.iconOk && row.displayOk;
  const { colors, mentionable, hoist } = row.patch;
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
        ...(cleanup
          ? { permissions: row.patch.permissions }
          : { colors, mentionable, hoist }),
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
    result.permissions !==
      (cleanup ? row.patch.permissions : row.role.permissions)
  )
    return {
      delay,
      error:
        "Discord " +
        r.status +
        (result?.code ? " (" + result.code + ")" : "") +
        " " +
        Object.keys(result?.errors ?? {}).join(", "),
    };
  return { delay, receipt: { school: row.school, icon: String(result.icon) } };
}
