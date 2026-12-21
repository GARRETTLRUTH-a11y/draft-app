import { getCache } from "@vercel/functions";
import { PVP_PARENT_CHANNEL_ID } from "@/lib/discordPvpThreads";
// Resolve the original PvP channel once per cache window. Never use the test server.
export async function leagueServer() {
  try {
    const cache = getCache();
    const key = "genesis-pvp-server/" + PVP_PARENT_CHANNEL_ID;
    const cached = await cache.get(key).catch(() => null);
    if (typeof cached === "string") return cached;
    const response = await fetch(
      "https://discord.com/api/v10/channels/" + PVP_PARENT_CHANNEL_ID,
      {
        headers: {
          Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(2500),
      },
    );
    if (!response.ok) return;
    const { guild_id, id } = await response.json();
    if (
      id !== PVP_PARENT_CHANNEL_ID ||
      typeof guild_id !== "string" ||
      !/^\d{16,21}$/.test(guild_id) ||
      guild_id === "1584385921405554800"
    )
      return;
    await cache.set(key, guild_id, { ttl: 21600 }).catch(() => {});
    return guild_id;
  } catch {
    return;
  }
}
