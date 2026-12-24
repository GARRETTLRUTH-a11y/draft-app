import { gameDayChat } from "./galleryDaily";
import { leagueServer } from "./leagueGuild";
import { leagueOrigin } from "./leagueShare";
import { discordSetting, browserChoice } from "./browserGuide";
import { latest, append } from "./genesisStore";
import { readDiscord, snowflake } from "./pvpStream";
import { weeklyRelease } from "./genesisRelease";
import type { SupabaseClient } from "@supabase/supabase-js";

export const notice = {
  content: [
    "## 📱 Genesis | Keep Your League Sign-In",
    "If Genesis sends you back to login when you tap a page, try opening league links in Safari or Chrome.",
    "",
    "**Change This Once on Your Phone**",
    "1. Open " + discordSetting + ".",
    "2. " +
      browserChoice +
      " This changes how all Discord links open on this device.",
    "3. Open <" +
      leagueOrigin +
      "/> in that browser and sign in with your linked Discord account.",
    "",
    "**Already inside Discord?** Tap the compass or ⋯ → Open in Browser. If that option is missing, copy the link and paste it into Safari or Chrome.",
    "",
    "**Save Genesis to Your Home Screen**",
    "🍎 iPhone · Safari → Share → Add to Home Screen",
    "🤖 Android · Chrome → ⋮ → Add to Home screen",
  ].join("\n"),
  allowed_mentions: { parse: [] },
  nonce: "gen-browser-20261224",
  enforce_nonce: true,
};
export async function announceBrowser(db: SupabaseClient) {
  if (!weeklyRelease() || Date.now() > Date.parse("2026-12-25T21:00:00Z"))
    return;
  const path = "notices/browser-20261224";
  if ((await latest(db, path)).version) return;
  const guild = await leagueServer();
  const app = process.env.DISCORD_APPLICATION_ID?.trim();
  if (!guild || !snowflake(app)) throw Error();
  const channel = gameDayChat(
    guild,
    await readDiscord("/guilds/" + guild + "/channels"),
  );
  if (!channel) throw Error();
  const destination = "/channels/" + channel.id + "/messages";
  const matches = (m: {
    author?: { id: string };
    content: string;
    channel_id: string;
    id: string;
  }) =>
    snowflake(m.id) &&
    m.channel_id === channel.id &&
    m.author?.id === app &&
    m.content === notice.content;
  const recent = await readDiscord(destination + "?limit=50");
  const previous = recent.find(matches);
  if (!(await append(db, path, 0, { status: "reserved", channel: channel.id })))
    return;
  let id = previous?.id;
  if (!id) {
    const response = await fetch("https://discord.com/api/v10" + destination, {
      method: "POST",
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(notice),
      signal: AbortSignal.timeout(7500),
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) throw Error("HTTP " + response.status);
    id = (await response.json()).id;
  }
  if (!snowflake(id) || !matches(await readDiscord(destination + "/" + id)))
    throw Error();
  await append(db, path, 1, {
    status: "verified",
    channel: channel.id,
    message: id,
  });
  console.info(
    "Genesis browser notice verified",
    channel.name,
    "https://discord.com/channels/" + guild + "/" + channel.id + "/" + id,
  );
}
