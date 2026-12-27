import { createClient } from "@supabase/supabase-js";
import { loadDesk } from "../lib/historyDeskStore.ts";
import { identify, content } from "./history-import.mjs";

export async function inspectHistory(guild, env = process.env) {
  const db = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const desk = await loadDesk(db);
  const store = db.storage.from("genesis-history-library");
  async function get(path) {
    const res = await fetch("https://discord.com/api/v10" + path, {
      cache: "no-store",
      redirect: "error",
      headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN.trim() },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw Error("Discord " + res.status);
    return res.json();
  }
  const channels = await get("/guilds/" + guild + "/channels");
  const active = await get("/guilds/" + guild + "/threads/active");
  const all = [];
  const name = (c) => c.name.toLowerCase().replace(/[^a-z0-9]/g, "");
  console.log(
    "HistoryAudit channels",
    JSON.stringify(
      channels
        .filter((c) =>
          /season.*summ|cfbhof|halloffame|history|submission/.test(name(c)),
        )
        .map((c) => [name(c), c.type]),
    ),
  );
  for (const kind of ["season", "hall"]) {
    const channel = identify(channels, guild, kind);
    if (!channel) throw Error("Missing channel");
    const msgs = [];
    for (let page = 0; page < 30; page++) {
      const batch = await get(
        "/channels/" +
          channel.id +
          "/messages?limit=100" +
          (page ? "&before=" + msgs.at(-1).id : ""),
      );
      if (
        batch.some(
          (m) => m.channel_id !== channel.id || !/^\d{15,21}$/.test(m.id),
        )
      )
        throw Error("Mismatch");
      msgs.push(...batch);
      if (batch.length < 100) break;
      if (page === 29) throw Error("History length");
    }
    const archived = await get(
      "/channels/" + channel.id + "/threads/archived/public?limit=100",
    ).catch(() => null);
    const saved = await store.download("imports/" + kind + ".json");
    const old = JSON.parse(await saved.data.text());
    const stories = desk.published.filter((x) => x.kind === kind);
    const req = desk.requests.filter((x) => x.kind === kind);
    const parent = channels.find((x) => x.id === channel.parent_id);
    const find = (a, m) =>
      a.find(
        (x) => x.id === "discord-" + m.id || x.source?.endsWith("/" + m.id),
      );
    const rows = msgs.filter((m) => [0, 19].includes(m.type));
    const summary = rows.map((m) => {
      const r = find(old, m),
        pub = find(stories, m),
        q = find(req, m);
      const files = m.attachments || [],
        body = content(m, kind);
      return {
        state: pub ? "live" : q?.status || "new",
        text: r
          ? r.body === (body || "See the attached record.")
            ? "same"
            : "changed"
          : "new",
        display: pub ? (pub.body === r?.body ? "same" : "edited") : "none",
        missing: files.filter((a) => !pub?.photos?.includes(a.id)).length,
        links: /https?:\/\/[^\s]*discord/i.test(body),
        embeds: m.embeds?.map((e) => e.type),
        attached: files.map((a) => [a.content_type, a.size]),
        length: body.length,
        thread: !!m.thread,
      };
    });
    console.log(
      "HistoryAudit " + kind,
      JSON.stringify({
        total: msgs.length,
        types: msgs.map((m) => m.type).filter((x) => ![0, 19].includes(x)),
        entries: rows.length,
        snapshot: old.length,
        published: stories.length,
        oldMissing: old.filter(
          (r) => !stories.some((x) => x.id === r.id || x.source === r.source),
        ).length,
        photos: stories.flatMap((x) => x.photos || []).length,
        attachments: rows.flatMap((m) => m.attachments || []).length,
        overwrites: channel.permission_overwrites.length,
        category: parent ? name(parent) : null,
        active: active.threads.filter((t) => t.parent_id === channel.id).length,
        archived: archived?.threads?.length ?? "unknown",
        newChannel: channels.filter((c) => name(c) === "historysubmissions")
          .length,
      }),
    );
    for (let i = 0; i < summary.length; i += 4)
      console.log(
        "HistoryAudit " + kind + " rows " + i,
        JSON.stringify(summary.slice(i, i + 4)),
      );
    all.push({ channel, kind, msgs, old, stories, rows });
  }
  return { db, desk, store, channels, all, get };
}
