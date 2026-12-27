import { advanceReminder } from "./advancePolicy";
import { nextGames, waitingGame, type Slate } from "./rtaGame";
import { createHash } from "node:crypto";
import { genesisRoom } from "./genesisRelease";
import { leagueOrigin } from "./leagueShare";
import { activeRequest, deadline } from "./rtaActions";
import { cpuAt } from "./autopilot";
import {
  periodHeading,
  readyPlayerIdsForWeek,
  type SeasonData,
} from "./season";
import type { DiscordMessage } from "./discordMessages";

const clean = (s: string) =>
  s
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[<>*_~|`\\]/g, "")
    .replace(/@/g, "＠")
    .trim();
const shorten = (s: string, n: number) =>
  s.length <= n ? s : s.slice(0, n - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
export function boardTitle(room: SeasonData) {
  return shorten(
    clean(periodHeading(room.periodLabel, room.currentWeek, room.seasonYear)),
    90,
  );
}
export const boardKey = (room: SeasonData) =>
  room.seasonYear + "-" + room.currentWeek;
const stamp = (iso: string) =>
  "<t:" + Math.floor(Date.parse(iso) / 1000) + ":f>";
export function boardMessage(
  room: SeasonData,
  gameReady?: number[],
  placeholder?: string,
  slate?: Slate,
): DiscordMessage & { content: string } {
  const now = Date.now(),
    upcoming = nextGames(room, slate);
  const w = room.advanceWindow;
  const planned =
    placeholder ||
    (w?.exactAt && Number.isFinite(Date.parse(w.exactAt)) && !w.customText
      ? (w.startsAt && Number.isFinite(Date.parse(w.startsAt))
          ? stamp(w.startsAt) + " – "
          : "") + stamp(w.exactAt)
      : shorten(clean(deadline(room)), 120));
  const done = new Set([
    ...readyPlayerIdsForWeek(room, room.currentWeek),
    ...(gameReady ?? []),
  ]);
  const rows = room.players
    .slice()
    .sort((a, b) => (a.team || a.name).localeCompare(b.team || b.name))
    .map((p) => {
      const cpu = cpuAt(room, p.team, room.currentWeek);
      const status = cpu
        ? "cpu"
        : done.has(p.id)
          ? "ready"
          : p.onVacation
            ? "away"
            : p.noResponse24h
              ? "silent"
              : "waiting";
      const req = activeRequest(room, p.id);
      const note =
        !cpu && req
          ? {
              pending: "Extension pending",
              granted: "Extended",
              denied: "Extension denied",
            }[req.status]
          : "";
      return {
        status,
        game: (limit: number) =>
          status === "waiting" || status === "silent"
            ? waitingGame(room, p.team, slate, now, limit)
            : "",
        readyOnVacation: status === "ready" && p.onVacation,
        name: clean(p.name) || "Coach",
        team: clean(p.team || ""),
        note,
      };
    });
  const sections = [
    ["waiting", "Still Waiting", "🔴"],
    ["silent", "No Response 24h+", "🔴"],
    ["away", "Vacation", "🔵"],
    ["ready", "Ready", "🟢"],
    ["cpu", "Autopilot · Excluded", "🟡"],
  ] as const;
  const count = (key: string) => rows.filter((p) => p.status === key).length;
  const total = rows.length - count("cpu"),
    left = count("waiting");
  const header = [
    "# " + boardTitle(room),
    "## ⏰ Next Advance · " + planned,
    advanceReminder,
    "**RTA · " +
      count("ready") +
      " of " +
      total +
      " ready · " +
      left +
      " waiting**" +
      (gameReady ? "" : " · Website & Discord only"),
  ];
  function render(limit: number, dense = false) {
    const parts = [header.join("\n")];
    for (const [key, label, icon] of sections) {
      const list = rows.filter((p) => p.status === key);
      if (!list.length) continue;
      const lines = list.map((p) => {
        const game = p.game(limit);
        const team =
          p.team && p.name !== p.team ? " · " + shorten(p.team, limit) : "";
        const note = p.note
          ? " · " + (dense ? p.note.replace("Extension ", "Ext. ") : p.note)
          : "";
        return (
          (p.readyOnVacation ? "🔵" : icon) +
          " **" +
          shorten(p.name, limit) +
          "**" +
          team +
          (game ? " · " + game : "") +
          (p.readyOnVacation ? " · Vacation" : "") +
          note
        );
      });
      parts.push(
        "### " + label + " · " + list.length + "\n" + lines.join("\n"),
      );
    }
    if (!dense && rows.length > 12)
      parts.push("**⏰ Next Advance · " + planned + "**");
    if (upcoming.length)
      parts.push(
        "### 🏈 Next Week’s PvPs · Week " +
          room.currentWeek +
          "\n" +
          upcoming
            .map(
              (g) =>
                "• " +
                shorten(clean(g.away), limit) +
                " at " +
                shorten(clean(g.home), limit),
            )
            .join("\n"),
      );
    return parts.join("\n\n");
  }
  let content = render(48);
  for (const limit of [36, 24, 16, 12, 10, 8, 6])
    if (content.length > 2000) content = render(limit, true);
  if (content.length > 2000)
    content =
      header.join("\n") +
      "\n\n" +
      sections
        .filter(([k]) => count(k))
        .map(
          ([key, label, icon]) =>
            icon + " **" + label + " · " + count(key) + "**",
        )
        .join("\n") +
      "\n\nView all coaches under View Check-Ins.";
  const base = leagueOrigin + "/season/room/" + genesisRoom + "?view=player";
  return {
    content,
    embeds: [],
    allowed_mentions: { parse: [] },
    flags: 1 << 12,
    enforce_nonce: true,
    nonce: createHash("sha256")
      .update("genesis-rta-board-" + boardKey(room))
      .digest("hex")
      .slice(0, 24),
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 3,
            label: "Ready to Advance",
            custom_id: "ready:" + genesisRoom,
          },
          { type: 2, style: 5, label: "View Check-Ins", url: base },
          {
            type: 2,
            style: 5,
            label: "Request Extension",
            url: base + "&leagueSection=extension#extension",
          },
        ],
      },
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 1,
            label: "Link Discord Account",
            custom_id: "link_account",
          },
          {
            type: 2,
            style: 1,
            label: "Create PvP Thread",
            custom_id: "create_pvp_thread",
          },
        ],
      },
    ],
  };
}
export type BoardPost = {
  id: string;
  channel_id: string;
  author?: { id: string };
  content?: string;
  embeds?: { title?: string }[];
  components?: { components?: { custom_id?: string }[] }[];
};
export function selectBoard(
  posts: BoardPost[],
  room: SeasonData,
  app: string,
  channel: string,
) {
  const title = boardTitle(room);
  const owned = posts.filter(
    (m) =>
      m.author?.id === app &&
      m.channel_id === channel &&
      /^[1-9]\d{15,20}$/.test(m.id) &&
      m.components?.some((row) =>
        row.components?.some((b) => b.custom_id === "ready:" + genesisRoom),
      ),
  );
  const board = owned.find(
    (m) =>
      m.content?.includes("\n**RTA · ") &&
      m.content.startsWith("# " + title + "\n"),
  );
  // Adopt one current-week status or announcement. Never convert an extension,
  // individual receipt, another bot's message, or an earlier week's check-in.
  return (
    board ??
    owned.find(
      (m) =>
        m.embeds?.[0]?.title?.startsWith(title + " · RTA update · ") ||
        (m.content?.startsWith("# " + title + "\n## 🗓️ ") && !m.embeds?.length),
    )
  );
}
