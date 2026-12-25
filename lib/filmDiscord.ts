import { leagueServer } from "./leagueGuild";
import { gameDayChat } from "./galleryDaily";
import { weeklyRelease } from "./genesisRelease";
import { leagueOrigin } from "./leagueShare";
import { clipBytes, editFilm, filmRoom, hashFilm, ledger } from "./filmStorage";
import {
  type Ballot,
  type Clip,
  type Vault,
  FilmError,
  hours48,
  requireFilm,
  scores,
  settle,
  stage,
  status,
} from "./filmBallot";
type Channel = {
  id: string;
  name: string;
  guild_id: string;
  type: number;
  parent_id?: string;
  permission_overwrites?: {
    id: string;
    type: number;
    allow: string;
    deny: string;
  }[];
};
async function call<T>(path: string, body?: FormData | string): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch("https://discord.com/api/v10/" + path, {
      method: body ? "POST" : "GET",
      body,
      headers: {
        Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
        ...(typeof body === "string"
          ? { "content-type": "application/json" }
          : {}),
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (r.status === 429) {
      const delay = Number((await r.json()).retry_after);
      if (delay > 0 && delay <= 6) {
        await new Promise((resolve) => setTimeout(resolve, delay * 1000 + 150));
        continue;
      }
    }
    requireFilm(
      r.ok,
      "Discord returned " +
        r.status +
        ". Check View Channel, Read History, Send Messages and Attach Files.",
    );
    return r.json();
  }
  throw new FilmError("Discord is busy. Delivery will retry.");
}
async function routes(create: boolean) {
  const guild = await leagueServer();
  requireFilm(guild, "Could not verify the Genesis server.");
  const channels = await call<Channel[]>("guilds/" + guild + "/channels");
  const day = gameDayChat(guild, channels);
  requireFilm(day, "Check #gameday-chat in the Genesis server.");
  const found = channels.filter(
    (c) =>
      c.name.toLowerCase().replace(/[^a-z]/g, "") === "playoftheweek" &&
      c.type === 0 &&
      (!c.guild_id || c.guild_id === guild),
  );
  requireFilm(
    found.length <= 1,
    "There are duplicate play-of-the-week channels.",
  );
  let target = found[0];
  if (!target && create) {
    const parent = channels.find((c) => c.id === day.id)!;
    requireFilm(
      Array.isArray(parent.permission_overwrites),
      "Create #play-of-the-week in the Genesis server first.",
    );
    try {
      target = await call<Channel>(
        "guilds/" + guild + "/channels",
        JSON.stringify({
          type: 0,
          name: "play-of-the-week",
          parent_id: parent.parent_id ?? null,
          permission_overwrites: parent.permission_overwrites,
        }),
      );
    } catch {
      throw new FilmError(
        "Create #play-of-the-week beside #gameday-chat and retry, or grant the bot Manage Channels.",
      );
    }
    requireFilm(
      target.guild_id === guild && target.type === 0,
      "Check the new channel.",
    );
  }
  return { target: target?.id, day: day.id };
}
export async function channelStatus(create = false) {
  const r = await routes(create);
  return r.target
    ? "#play-of-the-week and #gameday-chat found. No messages sent."
    : "#gameday-chat found. The first approved ballot will try to create #play-of-the-week with matching access.";
}
const clean = (x: string) => x.replace(/[\r\n<>@*_~|`\\]/g, " ").trim();
async function send(
  channel: string,
  b: Ballot,
  key: string,
  text: string,
  buttons: object[],
  clip?: Clip,
) {
  const mark = "GV-" + hashFilm(b.id + "/" + key).slice(0, 14);
  const path = "channels/" + channel + "/messages";
  const prior = await call<
    { id: string; author: { id: string }; content: string }[]
  >(path + "?limit=100");
  if (
    prior.some(
      (m) =>
        m.author.id === process.env.DISCORD_APPLICATION_ID?.trim() &&
        m.content.endsWith(mark),
    )
  )
    return;
  const data = new FormData();
  data.append(
    "payload_json",
    JSON.stringify({
      content: text + "\n-# " + mark,
      allowed_mentions: { parse: [] },
      flags: 4096,
      nonce: mark,
      enforce_nonce: true,
      components: buttons.length ? [{ type: 1, components: buttons }] : [],
      attachments: clip ? [{ id: 0, filename: "Genesis.mp4" }] : [],
    }),
  );
  if (clip)
    data.append(
      "files[0]",
      await clipBytes(clip.id, clip.digest),
      "Genesis.mp4",
    );
  const sent = await call<{
    channel_id: string;
    id: string;
    attachments?: unknown[];
  }>(path, data);
  requireFilm(
    sent.channel_id === channel &&
      sent.id &&
      (!clip || sent.attachments?.length),
    "Discord could not verify the clip.",
  );
}
function eligible(s: Vault, b: Ballot) {
  return (
    !!b.approved &&
    b.ids.length >= 2 &&
    b.ids.every((id) =>
      s.clips.some(
        (c) =>
          c.id === id &&
          !c.rejected &&
          c.season === b.season &&
          (b.round
            ? s.ballots.some((w) => w.approved && !w.round && w.winner === id)
            : c.week === b.week),
      ),
    )
  );
}
export async function deliverFilm() {
  if (!weeklyRelease()) return;
  const now = Date.now(),
    { state } = await ledger();
  if ((state.lease ?? 0) > now) return;
  const due = state.ballots.filter(
    (b) =>
      eligible(state, b) &&
      !b.announced &&
      status(b, now) !== "Open" &&
      !(status(b, now) === "Closed" && scores(b)[0].n === scores(b)[1].n),
  );
  if (!due.length) return;
  const room = await filmRoom();
  const b = due.find(
    (t) =>
      !t.wait ||
      t.season < room.seasonYear ||
      (t.season === room.seasonYear && t.week < room.currentWeek - 1),
  );
  if (!b) return;
  await editFilm((s) => {
    requireFilm((s.lease ?? 0) <= Date.now(), "A delivery is already running.");
    s.lease = Date.now() + 150000;
  });
  try {
    const before = (await ledger()).state;
    const current = before.ballots.find((x) => x.id === b.id)!;
    if (
      !current ||
      !eligible(before, current) ||
      current.announced ||
      status(current, Date.now()) === "Open"
    )
      return;
    const { target, day } = await routes(true);
    requireFilm(
      target && (!current.channel || current.channel === target),
      "Verify the original voting channel.",
    );
    const title = stage(current) + " · " + current.season;
    const clips = current.ids.map(
      (id) => before.clips.find((c) => c.id === id)!,
    );
    const apply = async (fn: (item: Ballot) => void) =>
      editFilm((s) => fn(s.ballots.find((x) => x.id === b.id)!));
    const letters = "ABCDE";
    const button = (c: Clip, i: number) => ({
      style: 3,
      type: 2,
      label: "Vote " + letters[i],
      custom_id: "film:" + b.id + ":" + c.id,
    });
    const caption = (c: Clip) =>
      [c.team, c.player, c.title, c.match]
        .filter(Boolean)
        .map(clean)
        .join(" · ");
    if (!current.opened) {
      await apply((t) => {
        t.wait = false;
        t.channel = target;
      });
      for (const [i, c] of clips.entries()) {
        if (current.sent.includes(c.id)) continue;
        await send(
          target,
          current,
          c.id,
          "### 🎬 " +
            title +
            " · " +
            letters[i] +
            " of " +
            letters[clips.length - 1] +
            "\n" +
            caption(c),
          [],
          c,
        );
        await apply((t) => {
          if (!t.sent.includes(c.id)) t.sent.push(c.id);
        });
      }
      const start = Date.now();
      await send(
        target,
        current,
        "poll",
        "## 🏆 " +
          title +
          "\n" +
          clips.map((c, i) => letters[i] + " · " + caption(c)).join("\n") +
          "\n\nOne vote per active coach. Change it until <t:" +
          Math.floor((start + hours48) / 1000) +
          ":f>. No voting for your own team. Results stay hidden until the decision.\n[Watch and vote on Genesis](<" +
          leagueOrigin +
          "/film-vault?ballot=" +
          b.id +
          ">)",
        clips.map(button),
      );
      await apply((t) => {
        t.opened = start;
      });
    } else {
      if (!current.winner) await apply((t) => settle(t, Date.now()));
      const result = (await ledger()).state.ballots.find((x) => x.id === b.id)!;
      if (!result.winner) return;
      const c = clips.find((x) => x.id === result.winner)!;
      const totals = scores(result).sort(
        (a, z) => z.n - a.n || Number(z.id === c.id) - Number(a.id === c.id),
      );
      const board = totals
        .map(
          (r, i) =>
            i +
            1 +
            ". " +
            clean(clips.find((x) => x.id === r.id)!.team) +
            " · " +
            r.n +
            " vote" +
            (r.n === 1 ? "" : "s"),
        )
        .join("\n");
      const text =
        "## 🏆 " +
        title +
        " Winner\n" +
        caption(c) +
        "\n\n" +
        board +
        (result.tieBreak ? "\nCommissioner tiebreak." : "") +
        "\n[Film Vault](<" +
        leagueOrigin +
        "/film-vault?play=" +
        c.id +
        ">)";
      await send(target, result, "result", text, []);
      if (!b.round || b.round === 2)
        await send(day, result, "gameday", text, [], c);
      await apply((t) => {
        t.announced = true;
      });
    }
    await editFilm((s) => {
      delete s.error;
    });
  } catch (e) {
    await editFilm((s) => {
      s.error =
        e instanceof FilmError
          ? e.message
          : "Delivery needs a retry. Verify the bot and private video storage.";
    });
  } finally {
    await editFilm((s) => {
      delete s.lease;
    });
  }
}
