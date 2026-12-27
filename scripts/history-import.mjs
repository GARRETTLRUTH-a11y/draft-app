// One-time, private snapshots. Discord is not a publication path. Imported
// entries stay in the owner's review queue until explicitly accepted.
import sharp from "sharp";
const bucket = "genesis-history-library";
const valid = (s) => /^\d{15,21}$/.test(s);
const clean = (s) =>
  (s || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
export function identify(channels, guild, kind) {
  const names =
    kind === "season"
      ? ["seasonsummary", "seasonsummaries"]
      : kind === "graveyard"
        ? [
            "coachgraveyard",
            "coachesgraveyard",
            "coachgraveyards",
            "cfbcoachgraveyard",
          ]
        : ["cfbhalloffame", "cfbhof"];
  const options = channels.filter(
    (c) =>
      valid(c.id) &&
      (!c.guild_id || c.guild_id === guild) &&
      [0, 5].includes(c.type) &&
      names.includes(clean(c.name)),
  );
  return options.length === 1 ? options[0] : null;
}
async function get(env, path) {
  const r = await fetch("https://discord.com/api/v10" + path, {
    headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN.trim() },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw Error("Discord " + r.status);
  return r.json();
}
async function copyPhoto(store, attachment) {
  const { url, id } = attachment;
  if (
    !valid(id) ||
    !/^https:\/\/cdn\.discordapp\.com\/attachments\//.test(url) ||
    !/^image\/(jpeg|png|webp|gif)/.test(attachment.content_type) ||
    attachment.size > 18000000
  )
    return;
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return;
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 18000000) return;
  const image = await sharp(bytes, { limitInputPixels: 42000000 })
    .rotate()
    .resize(2400, 3000, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 90 })
    .toBuffer();
  const result = await store.upload("art/" + id + ".webp", image, {
    upsert: false,
    contentType: "image/webp",
  });
  if (!result.error || String(result.error.statusCode) === "409") return id;
}
export function content(m, kind) {
  const names = new Map(
    (m.mentions || []).map((u) => [u.id, u.global_name || u.username]),
  );

  return [
    m.content,
    ...(m.embeds || [])
      .filter((e) => e.type === "rich")
      .flatMap((e) => [
        e.title,
        e.description,
        ...(e.fields || []).flatMap((f) => [f.name, f.value]),
      ]),
  ]
    .filter(Boolean)
    .join("\n\n")
    .replace(/<a?:(\w+):\d+>/g, ":$1:")
    .replace(/<@!?(\d+)>/g, (_, id) =>
      names.get(id) ? "@" + names.get(id) : "@coach",
    )
    .trim();
}
async function capture(store, env, kind) {
  const guild = (await get(env, "/channels/" + env.DISCORD_CHANNEL_ID.trim()))
    .guild_id;
  if (!valid(guild) || guild === "1584385921405554800")
    throw Error("Invalid guild");
  const channels = await get(env, "/guilds/" + guild + "/channels");
  const channel = identify(channels, guild, kind);
  if (!channel) {
    const related = channels.filter((c) =>
      /seasonsumm|halloffame|cfbhof|graveyard/.test(clean(c.name)),
    );
    console.log(
      "Genesis archive",
      kind,
      "no unique channel",
      related.map((c) => [clean(c.name).slice(0, 40), c.type]),
    );
    return;
  }
  const messages = [];
  for (let page = 0; page < 15; page++) {
    const batch = await get(
      env,
      "/channels/" +
        channel.id +
        "/messages?limit=100" +
        (page ? "&before=" + messages.at(-1).id : ""),
    );
    if (batch.some((m) => m.channel_id !== channel.id || !valid(m.id)))
      throw Error("Channel mismatch");
    messages.push(...batch);
    if (batch.length < 100) break;
    if (page === 14) throw Error("Pagination limit");
  }
  const rows = [];
  let files = 0;
  for (const m of messages.reverse()) {
    if (![0, 19].includes(m.type)) continue;
    const body = content(m, kind);
    const refs = m.attachments || [];
    if (!body && !refs.length) continue;
    const photos = [];
    for (const file of refs) {
      const id = await copyPhoto(store, file).catch(() => null);
      if (id) photos.push(id);
    }
    files += refs.length;
    const title =
      (body.split("\n").find(Boolean) || refs[0]?.filename || "")
        .replace(/[*_#~`]/g, "")
        .trim()
        .slice(0, 130) || "League archive";
    const year = body.match(/\b20[2-9]\d\b/)?.[0] || "";
    rows.push({
      id: "discord-" + m.id,
      kind,
      author: (m.author?.global_name || m.author?.username || "Discord").slice(
        0,
        72,
      ),
      created: m.timestamp,
      photos,
      ...(kind === "season" && {
        coachLabels: (m.mentions || [])
          .map((u) => u.global_name || u.username)
          .filter(Boolean)
          .map((name) => "@" + name),
      }),
      source:
        "https://discord.com/channels/" + guild + "/" + channel.id + "/" + m.id,
      title,
      year,
      body: body || "See the attached record.",
      missing: refs.length - photos.length,
    });
  }
  console.log(
    "Genesis archive",
    kind,
    "channel check",
    messages.length,
    "messages",
    files,
    "attachments",
    rows.filter((r) => r.year).length,
    "dated",
  );
  if (!rows.length) return;
  const { error } = await store.upload(
    "imports/" + kind + ".json",
    Buffer.from(JSON.stringify(rows)),
    { contentType: "application/json", upsert: false },
  );
  if (error) throw Error("Snapshot upload failed");
}
export async function importHistory(
  db,
  env,
  kinds = ["season", "hall", "graveyard"],
) {
  const entry = await db.storage.getBucket(bucket);
  if (!entry.data)
    await db.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: 12000000,
      allowedMimeTypes: ["application/json", "image/webp"],
    });
  if ((await db.storage.getBucket(bucket)).data?.public !== false)
    throw Error("History storage unavailable");
  const store = db.storage.from(bucket);
  const { data, error } = await store.list("imports");
  if (error) throw Error("History listing unavailable");
  for (const kind of kinds) {
    try {
      if (!data.some((x) => x.name === kind + ".json"))
        await capture(store, env, kind);
      const saved = await store.download("imports/" + kind + ".json");
      if (saved.data) {
        const rows = JSON.parse(await saved.data.text());
        console.log(
          "Genesis archive",
          kind,
          "private review",
          rows.length,
          "posts",
          rows.flatMap((r) => r.photos).length,
          "images",
          rows.reduce((sum, r) => sum + r.missing, 0),
          "uncopied files",
          rows[0]?.created?.slice(0, 10),
          rows.at(-1)?.created?.slice(0, 10),
        );
      }
    } catch (e) {
      console.log(
        "Genesis archive",
        kind,
        "import deferred",
        /^Discord \d+$/.test(e.message) ? e.message : e.name,
      );
    }
  }
}

// Archive files that aren't renderable gallery images separately. Use the
// original message ID so already-reviewed snapshots never need rewriting.
export async function preserveFiles(db, env, rows) {
  const missing = rows.filter(
    (r) => r.kind === "graveyard" && r.missing && r.source,
  );
  if (!missing.length) return;
  const bucket = "genesis-history-files";
  const max = 50 * 1024 * 1024;
  if (!(await db.storage.getBucket(bucket)).data)
    await db.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: max,
      allowedMimeTypes: ["application/octet-stream"],
    });
  if ((await db.storage.getBucket(bucket)).data?.public !== false)
    throw Error("Private file store unavailable");
  const store = db.storage.from(bucket);
  const existing = await store.list("graveyard");
  if (existing.error) throw Error("Cannot verify archive files");
  for (const r of missing) {
    const match = r.source.match(
      /^https:\/\/discord\.com\/channels\/(\d{15,21})\/(\d{15,21})\/(\d{15,21})$/,
    );
    if (!match || r.id !== "discord-" + match[3]) continue;
    const [, guild, channel, id] = match;
    if (
      existing.data.filter((f) => f.name.startsWith(id + "-")).length >=
      r.missing
    )
      continue;
    const home = await get(env, "/channels/" + env.DISCORD_CHANNEL_ID.trim());
    if (guild !== home.guild_id || guild === "1584385921405554800") continue;
    const target = identify(
      await get(env, "/guilds/" + guild + "/channels"),
      guild,
      "graveyard",
    );
    if (target?.id !== channel) continue;
    const msg = await get(env, "/channels/" + channel + "/messages/" + id);
    if (msg.id !== id || msg.channel_id !== channel) continue;
    for (const a of msg.attachments || []) {
      if (
        !valid(a.id) ||
        r.photos?.includes(a.id) ||
        !a.url?.startsWith(
          "https://cdn.discordapp.com/attachments/" +
            channel +
            "/" +
            a.id +
            "/",
        )
      )
        continue;
      const ext =
        a.filename
          ?.match(
            /\.(pdf|txt|csv|md|xlsx|docx|mp4|webm|mov|mp3|m4a|wav|png|webp|jpe?g|avif|gif|heic)$/i,
          )?.[1]
          ?.toLowerCase() || "bin";
      console.log("Genesis archive attachment", ext, a.size, "bytes");
      if (!a.size || a.size > max) continue;
      const response = await fetch(a.url, {
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        console.log("Genesis archive download unavailable", response.status);
        continue;
      }
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== a.size) continue;
      const saved = await store.upload(
        "graveyard/" + id + "-" + a.id + "." + ext,
        Buffer.from(bytes),
        { contentType: "application/octet-stream", upsert: false },
      );
      console.log(
        "Genesis archive file copy",
        saved.error?.statusCode || "saved",
      );
    }
  }
}
