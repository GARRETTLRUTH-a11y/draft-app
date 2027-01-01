import { botId, server, validId } from "./discordActivity";
import { discord } from "./roleAnnouncements";

const name = "Genesis Bot · Outside server invites";
const base = "guilds/" + server;
const path = base + "/auto-moderation/rules";
const roots = ["discord.gg/", "discord.com/invite/", "discordapp.com/invite/"];
type Invite = { code: string; guild?: { id: string } };
type Rule = {
  name: string;
  id: string;
  guild_id: string;
  creator_id: string;
  enabled: boolean;
  event_type: number;
  trigger_type: number;
  trigger_metadata: { keyword_filter?: string[]; allow_list?: string[]; regex_patterns?: string[] };
  actions: { type: number }[];
};
export function invitePolicy(invites: Invite[], vanity?: string | null) {
  const codes = new Set<string>();
  for (const invite of invites) {
    if (invite.guild && invite.guild.id !== server) throw Error("Wrong guild");
    codes.add(invite.code);
  }
  if (vanity) codes.add(vanity);
  const allow_list = [...codes].sort().flatMap((code) => {
    if (typeof code !== "string" || !/^[a-zA-Z0-9_-]{1,35}$/.test(code))
      throw Error("Unexpected invite format");
    return roots.map(root => "*" + root + code + "*");
  });
  if (allow_list.length > 100) throw Error("Too many invites");
  return {
    name,
    enabled: true,
    event_type: 1,
    trigger_type: 1,
    trigger_metadata: {
      keyword_filter: roots.map(root => "*" + root + "*"),
      allow_list,
    },
    actions: [{ type: 1 }],
  };
}
const same = (a: string[] = [], b: string[]) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

async function change(id: string, trigger_metadata: Rule["trigger_metadata"]) {
  const response = await fetch("https://discord.com/api/v10/" + path + "/" + id, {
    method: "PATCH", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: {
      Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ trigger_metadata }),
  });
  if (!response.ok) throw Error("Cannot sync invite exceptions");
}
// Create only during cutover. Reconcile the league's invite list only.
// Never log invite codes or member messages.
export async function syncInvites(install = false, get = discord, patch = change) {
  if (process.env.DISCORD_APPLICATION_ID?.trim() !== botId) throw Error("Wrong bot");
  const rules: Rule[] = await get(path);
  const selected = rules.filter(r => r.name === name);
  if (!selected.length && !install) return "off";
  if (selected.length > 1) throw Error("Ambiguous rule");
  const [invites, guild] = await Promise.all([get(base + "/invites"), get(base)]);
  if (guild.id !== server || !Array.isArray(invites)) throw Error("Missing guild");
  const wanted = invitePolicy(invites, guild.vanity_url_code);
  const meta = wanted.trigger_metadata;
  const create = async () => {
    const roles: { id: string; permissions: string; managed?: boolean }[] =
      await get(base + "/roles");
    const exempt_roles = roles.filter(r => r.id !== server && !r.managed &&
      (BigInt(r.permissions) & BigInt(40)) !== BigInt(0)).map(r => r.id);
    if (exempt_roles.length > 20) throw Error("Too many exemptions");
    return get(path, { ...wanted, exempt_roles });
  };
  const rule: Rule = selected[0] || await create();
  if (!rule.enabled && !install && rule.creator_id===botId && rule.guild_id===server && get===discord) return "off";
  if (rule.guild_id !== server || rule.creator_id !== botId || !validId(rule.id) ||
      rule.name !== name || !rule.enabled || rule.trigger_type !== 1 || rule.event_type !== 1 ||
      rule.actions.length !== 1 || rule.actions[0].type !== 1 ||
      rule.trigger_metadata.regex_patterns?.length ||
      !same(rule.trigger_metadata.keyword_filter, meta.keyword_filter))
    throw Error("Invite rule was customized or disabled");
  if (!same(rule.trigger_metadata.allow_list, meta.allow_list))
    await patch(rule.id, meta);
  if (install) {
    const saved: Rule = await get(path + "/" + rule.id);
    if (!saved.enabled || saved.creator_id !== botId || saved.guild_id !== server ||
        saved.actions.length !== 1 || saved.actions[0].type !== 1 ||
        !same(saved.trigger_metadata.keyword_filter, meta.keyword_filter) ||
        !same(saved.trigger_metadata.allow_list, meta.allow_list))
      throw Error("Invite rule not verified");
  }
  return "verified";
}

export async function setProtection(enabled:boolean) {
  if(process.env.DISCORD_APPLICATION_ID?.trim()!==botId)throw Error();
  const rules:Rule[]=await discord(path);
  const owned=rules.filter(r=>r.name===name&&r.creator_id===botId&&r.guild_id===server&&validId(r.id));
  if(owned.length!==1)throw Error("Check invite protection");
  const rule=owned[0];
  if(rule.trigger_type!==1||rule.event_type!==1||rule.actions.length!==1||rule.actions[0].type!==1||
    !same(rule.trigger_metadata.keyword_filter,invitePolicy([]).trigger_metadata.keyword_filter))throw Error();
  const res=await fetch("https://discord.com/api/v10/"+path+"/"+rule.id,{
    method:"PATCH",headers:{Authorization:"Bot "+process.env.DISCORD_BOT_TOKEN!.trim(),"Content-Type":"application/json"},
    redirect:"error",signal:AbortSignal.timeout(5000),body:JSON.stringify({enabled})
  });
  if(!res.ok||(await res.json()).enabled!==enabled)throw Error();
}
