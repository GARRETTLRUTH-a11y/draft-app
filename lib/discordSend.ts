// Actually delivers a built DiscordMessage. Shared by /api/discord/notify
// and /api/cron/season-reminders so both send the same way.

import type { DiscordMessage } from "@/lib/discordMessages";

export type DiscordSendResult = { ok: true } | { ok: false; error: string };

export async function sendDiscordMessage(
  message: DiscordMessage,
): Promise<DiscordSendResult> {
  return deliver(message);
}

// Destination comes only from a verified guild lookup. Never fall back to
// the RTA channel or a webhook for league news.
export async function sendWeeklyText(
  channel: string,
  content: string,
  nonce: string,
  quiet = false,
) {
  if (
    !/^[1-9]\d{15,20}$/.test(channel) ||
    channel === process.env.DISCORD_CHANNEL_ID?.trim() ||
    !content.trim() ||
    content.length > 2000
  )
    throw Error("Invalid weekly preview destination or text");
  return deliver(
    {
      content,
      embeds: [],
      allowed_mentions: { parse: [] },
      flags: quiet ? 4100 : 4,
      nonce,
      enforce_nonce: true,
    },
    channel,
  );
}

async function deliver(
  message: DiscordMessage,
  weekly?: string,
  retries = 2,
): Promise<DiscordSendResult> {
  // Prefer the bot whenever it's configured, so every message -- not just
  // ones with buttons -- posts as the actual "Genesis Bot" bot identity
  // instead of a plain incoming webhook's generic name/avatar.
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const channelId = weekly || process.env.DISCORD_CHANNEL_ID?.trim();

  if (botToken && channelId) {
    const response = await fetch(
      `https://discord.com/api/v10/channels/${channelId}/messages`,
      {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bot ${botToken}`,
        },
        body: JSON.stringify(message),
        signal: message.enforce_nonce ? AbortSignal.timeout(4500) : undefined,
      },
    );

    if (!response.ok) {
      const text = await response.text();
      if (weekly && response.status === 429 && retries > 0) {
        const seconds = Number(response.headers.get("retry-after") ??
          await Promise.resolve().then(()=>JSON.parse(text).retry_after).catch(()=>NaN));
        if (seconds > 0 && seconds <= 5) {
          await new Promise(resolve=>setTimeout(resolve, Math.ceil(seconds*1000)+100));
          return deliver(message,weekly,retries-1);
        }
      }
      return {
        ok: false,
        error: text || "Discord bot message request failed.",
      };
    }

    return { ok: true };
  }

  // Buttons only work when the bot sends the message -- Discord routes a
  // component interaction back to whichever Application owns the message,
  // and a plain incoming webhook doesn't own one.
  if (
    message.enforce_nonce ||
    (message.components && message.components.length > 0)
  ) {
    return {
      ok: false,
      error:
        "DISCORD_BOT_TOKEN/DISCORD_CHANNEL_ID are not configured on the server.",
    };
  }

  const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
  if (!webhookUrl) {
    return {
      ok: false,
      error: "DISCORD_WEBHOOK_URL is not configured on the server.",
    };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...message,
      username: "Genesis Bot",
      avatar_url: "https://cdn.discordapp.com/avatars/1530043065606340759/b2e61eee68f55567436d5e63f23853ac.png?size=256",
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    return { ok: false, error: text || "Discord webhook request failed." };
  }

  return { ok: true };
}
