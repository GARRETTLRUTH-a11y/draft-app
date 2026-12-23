// Resolve the two permanent destinations in the guild already verified by
// checkBot. Discord permits duplicate names. Never silently choose one.
type Channel = { id: string; guild_id: string; name: string; type: number };
const snowflake = (id: string) => /^[1-9]\d{15,20}$/.test(id);
const nameOf = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export function weekChannels(guild: string, channels: Channel[]) {
  if (!snowflake(guild) || guild === "1584385921405554800")
    throw Error("Check the Genesis server");
  const find = (name: string) => {
    const found = channels.filter(
      (c) =>
        c.guild_id === guild &&
        [0, 5].includes(c.type) &&
        snowflake(c.id) &&
        nameOf(c.name) === nameOf(name),
    );
    return found.length === 1 ? found[0].id : null;
  };
  return { advance: find("advance-time"), weekly: find("weekly-preview") };
}

export async function discoverWeekChannels(
  guild: string,
  token: string,
  request = fetch,
) {
  if (!snowflake(guild) || guild === "1584385921405554800")
    throw Error("Check the Genesis server");
  const response = await request(
    "https://discord.com/api/v10/guilds/" + guild + "/channels",
    {
      method: "GET",
      headers: { Authorization: "Bot " + token.trim() },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5500),
    },
  );
  if (!response.ok) throw Error("Cannot verify Discord channels");
  const channels: Channel[] = await response.json();
  return weekChannels(
    guild,
    channels.map((c) => ({ ...c, guild_id: c.guild_id ?? guild })),
  );
}
