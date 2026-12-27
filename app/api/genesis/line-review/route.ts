import { memberAccess } from "@/lib/memberAccess";
import { weeklyRelease, genesisRoom } from "@/lib/genesisRelease";
import { adminDB, prepareVault, vault } from "@/lib/genesisStore";
import { readWagerRoom, replace, syncWager } from "@/lib/wagerStore";
import {
  readDiscord,
  verifyThread,
  scanStream,
  snowflake,
} from "@/lib/pvpStream";
import { safeTitle } from "@/lib/pvpTitleSync";
import { titleGames } from "@/lib/pvpTitles";
import { wagerClosed } from "@/lib/weeklyWager";
import { tickets } from "@/lib/pickLedger";
import { buildGenesisMatchupComponents } from "@/lib/genesisPicks";
import { createHash } from "node:crypto";
export const maxDuration = 60;
const send = (message: string, extra: object = {}) =>
  Response.json(
    { message, ...extra },
    { headers: { "Cache-Control": "private, no-store" } },
  );
const notice =
  "📢 **Line Correction · Kentucky at NC State**\nThe original spread listed the wrong favorite. The corrected line is **NC State -7.5 · Kentucky +7.5**.\n\nAll previous picks for this game have been reset and the play-money stakes released. If you already picked, please submit a new pick before kickoff. Sorry for the mix-up!";
async function handle(req: Request) {
  let phase = "checking matchup";
  try {
    const access = await memberAccess(req);
    if (!access?.owner || access.id !== genesisRoom || !weeklyRelease())
      return send("Commissioner access required.");
    const db = adminDB(),
      row = await readWagerRoom(db);
    if (!row) return send("Room unavailable.");
    const room = row.season_data;
    const matches = titleGames(room).filter(
      (g) =>
        g.seasonYear === 2029 &&
        g.seasonWeek === 7 &&
        g.awayTeam === "Kentucky" &&
        g.homeTeam === "NC State",
    );
    if (matches.length !== 1 || room.currentWeek !== 7)
      return send("No unique Week 6 matchup.");
    const g = matches[0],
      bot = process.env.DISCORD_APPLICATION_ID!.trim();
    if (!snowflake(g.starterMessageId) || !snowflake(g.threadId))
      return send("Missing thread details.");
    const guild = await verifyThread(g),
      path = "/channels/" + g.threadId;
    if (!safeTitle(g, await readDiscord(path), guild, bot))
      return send("Thread mismatch.");
    const starter = path + "/messages/" + g.starterMessageId;
    const msg = await readDiscord(starter);
    if (
      msg.channel_id !== g.threadId ||
      msg.author.id !== bot ||
      !msg.content.includes("GENESIS LINE")
    )
      return send("Check thread starter.");
    const line = "NC State -7.5";
    const corrected = g.displayLine === line && g.awayLine === 7.5;
    const count = tickets(g).length;
    const info =
      "2029 Week 6 · Kentucky at NC State · " +
      g.status +
      " · " +
      g.displayLine +
      " · " +
      count +
      " active picks";
    const key = "line-review/" + genesisRoom + "/" + g.threadId + "/";
    const id = createHash("sha256")
      .update(
        JSON.stringify([g.id, g.threadId, g.awayLine, g.picks, g.marketPicks]),
      )
      .digest("hex");
    const repair =
      corrected &&
      !!(g as typeof g & { lineResetReceipt?: string }).lineResetReceipt;
    if (
      !repair &&
      (g.awayLine >= 0 ||
        g.favorite !== "Kentucky" ||
        wagerClosed(room, g) ||
        g.ruling ||
        g.watch?.stream)
    )
      return send(info + " · No reset available.");
    if (req.method === "GET") return send(info + "\n" + notice, { id, repair });
    const input = await req.json();
    if (input.id !== id || input.confirm !== line)
      return send("Picks changed. Refresh to review.");
    let reset = count;
    if (!repair) {
      phase = "verifying private backup";
      await prepareVault(db);
      const store = db.storage.from(vault);
      const file = key + id + ".json",
        snapshot = JSON.stringify({
          id: g.id,
          thread: g.threadId,
          line: g.displayLine,
          awayLine: g.awayLine,
          favorite: g.favorite,
          spread: g.spread,
          picks: g.picks,
          marketPicks: g.marketPicks,
        });
      await store.upload(file, Buffer.from(snapshot), {
        contentType: "application/json",
        upsert: false,
      });
      const backup = await store.download(file);
      if (!backup.data || (await backup.data.text()) !== snapshot)
        return send("Could not verify backup. No reset.");
      phase = "checking kickoff";
      if ((await scanStream(db, room, g, guild)) || wagerClosed(room, g))
        return send("Kickoff detected. No reset.");
      const updated = {
        ...g,
        awayLine: 7.5,
        spread: 7.5,
        favorite: "NC State",
        displayLine: line,
        lineConfirmedAt: new Date().toISOString(),
        picks: {},
        marketPicks: [],
        pickSyncPending: true,
        lineResetReceipt: id,
        lineResetCount: count,
      };
      const state = room.genesisPicks!;
      phase = "saving correction";
      if (
        !(await replace(db, row, {
          ...room,
          genesisPicks: {
            ...state,
            matchups: state.matchups.map((m) => (m === g ? updated : m)),
          },
        }))
      )
        return send("Room changed. Reload before retrying.");
    } else reset = (g as typeof g & { lineResetCount: number }).lineResetCount;
    phase = "verifying corrected spread";
    const fresh = (
      await readWagerRoom(db)
    )?.season_data.genesisPicks?.matchups.find((m) => m.id === g.id);
    if (
      !fresh ||
      fresh.threadId !== g.threadId ||
      fresh.awayLine !== 7.5 ||
      fresh.displayLine !== line
    )
      return send("Check saved line.");
    async function write(route: string, method: string, body: object) {
      const res = await fetch("https://discord.com/api/v10" + route, {
        method,
        headers: {
          Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...body, allowed_mentions: { parse: [] } }),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw Error();
      return res.json();
    }
    phase = "updating game header";
    const content = msg.content.replace(
      /(\*\*GENESIS LINE\*\*\s*\*\*)[^*]+(\*\*)/,
      "$1" + line + "$2",
    );
    if (!content.includes("**NC State -7.5**"))
      return send("Header format changed. Check starter.");
    await write(starter, "PATCH", {
      content,
      components: buildGenesisMatchupComponents(genesisRoom, fresh),
    });
    const saved = await readDiscord(starter);
    const labels = saved.components[0].components.map(
      (v: { label: string }) => v.label,
    );
    if (
      saved.content !== content ||
      !labels.includes("NC State -7.5") ||
      !labels.includes("Kentucky +7.5")
    )
      throw Error();
    phase = "syncing pick summary";
    if (!(await syncWager(db, g.id))) throw Error();
    phase = "posting correction";
    const list = await readDiscord(path + "/messages?limit=100");
    const post =
      list.find(
        (m: { author: { id: string }; content: string }) =>
          m.author.id === bot && m.content === notice,
      ) ??
      (await write(path + "/messages", "POST", {
        content: notice,
        nonce: "fix-" + g.threadId,
        enforce_nonce: true,
      }));
    const read = await readDiscord(path + "/messages/" + post.id);
    if (
      read.content !== notice ||
      read.author.id !== bot ||
      read.channel_id !== g.threadId
    )
      throw Error();
    return send(
      "Verified NC State -7.5 · Kentucky +7.5 · " +
        reset +
        " picks reset. Header, buttons, summary and correction verified.",
      {
        url:
          "https://discord.com/channels/" +
          guild +
          "/" +
          g.threadId +
          "/" +
          post.id,
      },
    );
  } catch {
    return send(
      "Stopped while " + phase + ". Reload to verify before retrying.",
    );
  }
}
export const GET = handle,
  POST = handle;
