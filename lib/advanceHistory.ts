import { getCache } from "@vercel/functions";
import type { SupabaseClient } from "@supabase/supabase-js";
import { latest } from "./genesisStore";
import { boardKey, boardTitle, selectBoard, type BoardPost } from "./rtaBoard";
import { leagueServer } from "./leagueGuild";
import { discoverWeekChannels } from "./discordWeekChannels";
import { snowflake } from "./pvpStream";
import { weeklyRelease } from "./genesisRelease";
import type { SeasonData } from "./season";

type Guard = {
  channel: string;
  app: string;
  token: string;
  msg: string;
  room: SeasonData;
};
export async function clearBeforeBoard(
  { channel, app, token, msg, room }: Guard,
  request = fetch,
) {
  if (![channel, app, msg].every(snowflake) || !token) throw Error("settings");
  const base = "https://discord.com/api/v10/channels/" + channel + "/messages";
  const call = async (
    suffix: string,
    method = "GET",
    ids?: string[],
    retry = true,
  ): Promise<any> => {
    const response = await request(base + suffix, {
      method,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4500),
      headers: {
        Authorization: "Bot " + token,
        "Content-Type": "application/json",
        ...(method === "GET"
          ? {}
          : { "X-Audit-Log-Reason": "Genesis%20weekly%20advance%20cleanup" }),
      },
      body: ids ? JSON.stringify({ messages: ids }) : undefined,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const code = Number(body?.code) || 0;
      if (response.status === 429 && retry) {
        const ms =
          Math.ceil(
            Number(body?.retry_after ?? response.headers.get("retry-after")) *
              1000,
          ) + 150;
        if (ms > 150 && Date.now() - start + ms < 26000) {
          await new Promise((resolve) => setTimeout(resolve, ms));
          return call(suffix, method, ids, false);
        }
      }
      if (method === "DELETE" && response.status === 404 && code === 10008)
        return;
      console.warn(
        "Genesis advance cleanup paused",
        method,
        response.status,
        code,
      );
      throw Error("Discord cleanup deferred");
    }
    if (method === "GET") return response.json();
    if (response.status !== 204) throw Error("Unverified deletion");
    if (response.headers.get("x-ratelimit-remaining") === "0") {
      const ms =
        Math.ceil(
          Number(response.headers.get("x-ratelimit-reset-after")) * 1000,
        ) + 100;
      if (ms > 100 && ms < 8000)
        await new Promise((resolve) => setTimeout(resolve, ms));
    }
  };
  async function verify() {
    const board: BoardPost = await call("/" + msg);
    if (
      board.id !== msg ||
      !board.content?.startsWith(
        "# " + boardTitle(room) + "\n## ⏰ Next Advance · ",
      ) ||
      !board.content.includes("\n**RTA · ") ||
      selectBoard([board], room, app, channel) !== board
    )
      throw Error("Unverified RTA board");
  }
  let removed = 0;
  const start = Date.now();
  // Always page from the protected ID. Interrupted runs resume from Discord's current state.
  for (let i = 0; i < 10 && Date.now() - start < 26000; i++) {
    await verify();
    const page: BoardPost[] = await call("?limit=100&before=" + msg);
    if (
      !Array.isArray(page) ||
      page.length > 100 ||
      page.some(
        (p) =>
          p.channel_id !== channel ||
          !snowflake(p.id) ||
          BigInt(p.id) >= BigInt(msg),
      ) ||
      new Set(page.map((p) => p.id)).size !== page.length
    )
      throw Error("Invalid advance history");
    if (!page.length) {
      await verify();
      return { removed, empty: true };
    }
    if (i === 0) console.info("Genesis advance cleanup batch", page.length);
    const ids = page.map((p) => p.id);
    const recent = ids.filter(
      (id) =>
        Number(BigInt(id) >> BigInt(22)) + 1420070400000 >
        Date.now() - 14 * 86400000 + 600000,
    );
    if (recent.length >= 2) {
      await call("/bulk-delete", "POST", recent);
      removed += recent.length;
    } else {
      for (const id of ids) {
        if (Date.now() - start >= 26000) break;
        await call("/" + id, "DELETE");
        removed++;
      }
    }
  }
  return { removed, empty: false };
}

export async function cleanAdvance(db: SupabaseClient, room: SeasonData) {
  if (!weeklyRelease()) return;
  const app = process.env.DISCORD_APPLICATION_ID?.trim(),
    token = process.env.DISCORD_BOT_TOKEN?.trim(),
    channel = process.env.DISCORD_CHANNEL_ID?.trim();
  if (!snowflake(app) || !snowflake(channel) || !token) return;
  const cache = getCache(),
    key = "advance-clean-v1/" + channel + "/" + boardKey(room);
  if (await cache.get(key)) return;
  const msg = (
    await latest<{ message?: string }>(
      db,
      "rta-board/" + channel + "/" + boardKey(room),
    )
  ).value?.message;
  if (!snowflake(msg)) return;
  const guild = await leagueServer();
  if (!guild || (await discoverWeekChannels(guild, token)).advance !== channel)
    return;
  const result = await clearBeforeBoard({ app, channel, token, msg, room });
  console.info(
    "Genesis advance cleanup",
    boardKey(room),
    JSON.stringify(result),
  );
  if (result.empty) await cache.set(key, msg, { ttl: 86400 });
}
