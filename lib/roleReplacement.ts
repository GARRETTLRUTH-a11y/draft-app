import { replacements } from "./roleAudit";
import {
  roleSchool,
  validId,
  lookup,
  type Directory,
  type Role,
} from "./teamRoles";
import { GENESIS_ROLE_ID } from "./discordPvpThreads";
import { teamKey } from "./dynasty";
import type { SeasonData } from "./season";
import { inspectStyle } from "./roleStyle";

export type Pair = { school: string; old: Role; created?: Role };
export function editable(r: Role, d: Directory) {
  return (
    d.manage &&
    validId(r.id) &&
    r.id !== GENESIS_ROLE_ID &&
    r.id !== d.guild &&
    !r.tags &&
    r.managed === false &&
    r.position < d.top
  );
}
export function readyReplacement(p: Pair, d: Directory) {
  const current = d.roles.find((r) => r.id === p.created?.id);
  if (
    !current ||
    !editable(current, d) ||
    current.id === p.old.id ||
    current.name !== p.old.name ||
    roleSchool(current.name) !== p.school ||
    current.permissions !== "0" ||
    !p.created?.icon
  )
    return false;
  return !!inspectStyle(current, d, true, {
    school: p.school,
    icon: p.created.icon,
  })?.done;
}
export function newMapping(room: SeasonData, pairs: Pair[], d: Directory) {
  const ids = { ...room.discordTeamRoleIds };
  for (const p of pairs) {
    if (
      !replacements.includes(p.school) ||
      !readyReplacement(p, d) ||
      room.players.some((x) => teamKey(x.team) === teamKey(p.school))
    )
      throw Error("Unexpected school or assignment");
    for (const [key, id] of Object.entries(ids)) {
      if (teamKey(key) === teamKey(p.school)) delete ids[key];
      else if (id === p.old.id || id === p.created!.id)
        throw Error("Cross-school mapping");
    }
    ids[p.school] = p.created!.id;
  }
  const next = { ...room, discordTeamRoleIds: ids };
  if (pairs.some((p) => lookup(next, p.school, d).issue))
    throw Error("Replacement did not pass assignment checks");
  return next;
}
export function oldRoleSafe(
  p: Pair,
  d: Directory,
  usage: {
    members: number | null;
    channels: number | null;
    emojis: number | null;
  },
  room: SeasonData,
) {
  const live = d.roles.find((r) => r.id === p.old.id);
  return (
    !!live &&
    replacements.includes(p.school) &&
    editable(live, d) &&
    live.name === p.old.name &&
    roleSchool(live.name) === p.school &&
    live.permissions === p.old.permissions &&
    live.icon === p.old.icon &&
    usage.members === 0 &&
    usage.channels === 0 &&
    usage.emojis === 0 &&
    !room.players.some((x) => teamKey(x.team) === teamKey(p.school)) &&
    !Object.values(room.discordTeamRoleIds ?? {}).includes(live.id)
  );
}
