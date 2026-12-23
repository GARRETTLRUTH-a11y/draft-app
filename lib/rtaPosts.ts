import { createHash } from "node:crypto";
import {
  periodHeading,
  type ExtensionRequest,
  type SeasonData,
} from "./season";
import {
  activeRequest,
  groups,
  deadline,
  expected,
  type RtaAction,
} from "./rtaActions";
import { genesisRoom } from "./genesisRelease";
import { leagueOrigin } from "./leagueShare";
import type { DiscordMessage } from "./discordMessages";

const clean = (text: string) =>
  text
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[<>*_~|`\\]/g, "")
    .replace(/@/g, "＠");
const when = (iso: string) =>
  "<t:" + Math.floor(Date.parse(iso) / 1000) + ":F>";
export function rtaPost(
  room: SeasonData,
  action: RtaAction,
  r?: ExtensionRequest,
  gameReady?: number[],
  now = Date.now(),
): DiscordMessage {
  const week = clean(
    periodHeading(room.periodLabel, room.currentWeek, room.seasonYear),
  ).slice(0, 90);
  const advance = room.advanceWindow?.exactAt
    ? (room.advanceWindow.startsAt
        ? when(room.advanceWindow.startsAt) + " – "
        : "") + when(room.advanceWindow.exactAt)
    : clean(deadline(room)).slice(0, 300);
  const fields: { name: string; value: string }[] = [];
  const player = room.players.find((p) => p.id === r?.playerId);
  const name = clean(player?.team || player?.name || "Coach");
  let title = "Ready to advance",
    description = "Next advance · " + advance,
    color = 0xe8bf59;
  const status = action === "status";
  if (status) {
    const g = groups(room, gameReady || []);
    const subject = (team: string) => {
      const p = room.players.find((p) => (p.team || p.name) === team);
      const req = p && activeRequest(room, p.id);
      const note =
        req?.status === "pending"
          ? " · extension pending"
          : req?.status === "granted"
            ? " · extended"
            : req?.status === "denied"
              ? " · denied"
              : "";
      return (
        clean(team).slice(0, 36) +
        (p?.team ? " (" + clean(p.name).slice(0, 22) + ")" : "") +
        note
      );
    };
    title = "RTA update · " + g.waiting.length + " left";
    description +=
      "\n" +
      g.ready.length +
      " of " +
      (room.players.length - g.cpu.length) +
      " checked in · " +
      (gameReady ? "RTA + in game" : "RTA only · game sync unavailable");
    for (const [label, teams] of [
      ["Still waiting", g.waiting],
      ["Ready", g.ready],
      ["Away / vacation", g.away],
      ["No response 24h+", g.silent],
      ["CPU* · excluded", g.cpu],
    ] as const) {
      if (!teams.length) continue;
      let value = "";
      for (const team of teams) {
        const line = subject(team);
        if (value.length + line.length + 1 > 1000) {
          fields.push({ name: label, value });
          value = "";
        }
        value += (value ? "\n" : "") + line;
      }
      fields.push({ name: label + " · " + teams.length, value });
    }
  } else if (r) {
    if (r.status === "pending") {
      title = "Extension requested · " + name;
      color = 0xe65357;
      description =
        (r.expectedPlayAt ? "Expected play time · " : "Requested through · ") +
        (r.expectedPlayAt ? when(r.expectedPlayAt) : clean(expected(r))) +
        "\n" +
        (r.reason ? "> " + clean(r.reason).slice(0, 300) + "\n" : "") +
        "Awaiting commissioner review.\n" +
        description;
    } else if (r.status === "granted") {
      title = "Extension approved · " + name;
      color = 0x56d998;
      description =
        "New advance · " + (r.grantedUntil ? when(r.grantedUntil) : advance);
      if (r.grantedUntil && room.advanceWindow?.exactAt !== r.grantedUntil)
        description += "\nCurrent schedule · " + advance;
    } else {
      title = "Extension denied · " + name;
      color = 0xe65357;
      description = "Advance unchanged · " + advance;
    }
  } else if (action === "change") title = "Advance time updated";
  const announce = action === "change" || action === "repost";
  const key = r
    ? [r.id, r.status]
    : [action, Math.floor(now / 15000), description, fields];
  return {
    content: announce
      ? "# " +
        week +
        "\n## 🗓️ " +
        (action === "change" ? "Updated advance" : "Planned advance") +
        " · " +
        advance
      : undefined,
    embeds: announce
      ? []
      : [
          {
            title: week + " · " + title,
            description,
            fields,
            color,
            footer: { text: "Genesis Dynasty • Ready to advance" },
          },
        ],
    allowed_mentions: { parse: [] },
    enforce_nonce: true,
    nonce: createHash("sha256")
      .update(JSON.stringify([room.seasonYear, room.currentWeek, key]))
      .digest("hex")
      .slice(0, 24),
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 3,
            label: "Ready to advance",
            custom_id: "ready:" + genesisRoom,
          },
          {
            type: 2,
            style: 5,
            label: "View check-ins",
            url: leagueOrigin + "/season/room/" + genesisRoom + "?view=player",
          },
          {
            type: 2,
            style: 5,
            label: "Request extension",
            url:
              leagueOrigin +
              "/season/room/" +
              genesisRoom +
              "?view=player&leagueSection=extension#extension",
          },
        ],
      },
    ],
  };
}
