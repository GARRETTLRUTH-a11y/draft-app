import { historyChannel } from "../lib/historySubmission.ts";
import { archiveKinds, sections, paths } from "../lib/historyDesk.ts";
import { leagueOrigin } from "../lib/leagueShare.ts";
import { GENESIS_ROLE_ID } from "../lib/discordPvpThreads.ts";

export async function welcome(guild) {
  const bot = process.env.DISCORD_APPLICATION_ID.trim();
  if (guild !== historyChannel.guild) throw Error("Archive check guild");
  const url = "https://discord.com/api/v10/channels/" + historyChannel.id;
  async function call(path, body) {
    const r = await fetch(url + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN.trim(),
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(9000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!r.ok) throw Error("Discord " + r.status);
    return r.json();
  }
  const channel = await call("");
  const roles = channel.permission_overwrites;
  if (
    channel.guild_id !== guild ||
    channel.name !== "history-submissions" ||
    channel.type !== 0 ||
    !roles.some(
      (r) =>
        r.id === GENESIS_ROLE_ID &&
        Number(r.allow) & 1024 &&
        Number(r.deny) & 2048,
    ) ||
    !roles.some((r) => r.id === guild && Number(r.deny) & 1024)
  )
    throw Error("Archive check channel");
  const prior = await call("/messages?limit=10");
  const buttons = archiveKinds.map((kind) => ({
    type: 2,
    style: 1,
    label: sections[kind],
    custom_id: "history:" + kind,
  }));
  let msg = prior.find(
    (m) =>
      m.author.id === bot &&
      m.components?.[0]?.components?.[0]?.custom_id === "history:season",
  );
  if (!msg && !prior.length) {
    msg = await call("/messages", {
      content:
        "## Genesis League History\n**Which page should your entry appear on?**\nChoose a page below to open a private form. Add your story and up to four images. The commissioner reviews each submission before it appears on the website.\n\n**Read the archives**\n" +
        archiveKinds
          .map((k) => "[" + sections[k] + "](" + leagueOrigin + paths[k] + ")")
          .join("  •  "),
      flags: 4,
      allowed_mentions: { parse: [] },
      components: [{ type: 1, components: buttons }],
      nonce: "genesis-history-desk-1",
      enforce_nonce: true,
    });
  }
  if (!msg) throw Error("Archive check existing");
  const saved = await call("/messages/" + msg.id);
  if (
    saved.author.id !== bot ||
    saved.channel_id !== channel.id ||
    !buttons.every(
      (b, i) =>
        saved.components?.[0]?.components?.[i]?.custom_id === b.custom_id,
    )
  )
    throw Error("Archive check prompt");
  console.log("HistoryAudit confirmed prompt", saved.id);
}
