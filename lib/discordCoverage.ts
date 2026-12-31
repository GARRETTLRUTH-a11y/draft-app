import { server, botId, type MemberRow } from "./discordActivity";
import { discord } from "./roleAnnouncements";

// Discord's user ID and application ID can differ for older bots.
const legacy = [
  ["Dyno", "155149108183695360", "161660517914509312"],
  ["Carl-bot", "235148962103951360", "235148962103951360"],
  ["EazyAutodelete", "746453621821931634", "746453621821931634"],
  ["Message Scheduler", "810918366045798451", "810918366045798451"],
];
type App = { application?: { id: string; bot?: { id: string } } };
type Role = { id: string; permissions: string; position: number };
export async function legacyStatus(get = discord) {
  const base = "guilds/" + server + "/";
  const [apps, members, roles]: [App[], MemberRow[], Role[]] = await Promise.all([
    get(base + "integrations"),
    get(base + "members?limit=1000"),
    get(base + "roles"),
  ]);
  const me = members.find(m => m.user.id === botId && m.user.bot);
  if (!me || members.length >= 1000 || !Array.isArray(apps))
    throw Error("Incomplete Discord roster");
  const present = legacy.filter(([, user, app]) =>
    members.some(m => m.user.id === user && m.user.bot) ||
    apps.some(i => i.application?.id === app || i.application?.bot?.id === user)
  );
  if (!present.length) return null;
  const myRoles = roles.filter(r => r.id === server || me.roles.includes(r.id));
  if (!myRoles.some(r => r.id === server)) throw Error("Incomplete Discord roles");
  const kick = myRoles.some(r => (BigInt(r.permissions) & BigInt(10)) !== BigInt(0));
  const highest = Math.max(...myRoles.map(r => r.position));
  const blocked = present.some(([, user]) => {
    const target = members.find(m => m.user.id === user);
    return !target || roles.some(r => target.roles.includes(r.id) && r.position >= highest);
  });
  return { bots: present.map(([name]) => name), kick, blocked };
}
