import { createPublicKey, verify } from "node:crypto";
import { gameButtons, safeText, weekButtons, payloads } from "./discordCards";
import { ReviewError } from "./dynasty";
import type { roomConsole, Input } from "./roomConsole";
import type { Patch } from "./roomPreview";

export type Interaction = {
  id: string;
  type: number;
  application_id?: string;
  guild_id?: string;
  member?: { user?: { id: string } };
  data?: {
    name?: string;
    custom_id?: string;
    options?: { name: string; value: string }[];
    components?: { components?: { custom_id: string; value: string }[] }[];
  };
};
export function verifyPreview(
  headers: Headers,
  raw: string,
  key: string,
  now = Date.now(),
) {
  const timestamp = headers.get("x-signature-timestamp") ?? "";
  const sig = headers.get("x-signature-ed25519") ?? "";
  if (
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Number(timestamp) * 1000 - now) > 120000 ||
    !/^([0-9a-f]{2}){64}$/i.test(sig) ||
    !/^([0-9a-f]{2}){32}$/i.test(key)
  )
    return false;
  try {
    const publicKey = createPublicKey({
      key: Buffer.from("302a300506032b6570032100" + key, "hex"),
      format: "der",
      type: "spki",
    });
    return verify(
      null,
      Buffer.from(timestamp + raw),
      publicKey,
      Buffer.from(sig, "hex"),
    );
  } catch {
    return false;
  }
}
export function privateReply(
  text: string,
  controls?: ReturnType<typeof weekButtons>,
) {
  const card = payloads({
    name: "Preview",
    time: "",
    text: "**Genesis · Preview**\n" + safeText(text).slice(0, 1800),
    controls,
  })[0];
  return { type: 4, data: { ...card, flags: 64 } };
}
function modal(id: string, title: string, fields: string[][]) {
  return {
    type: 9,
    data: {
      custom_id: id,
      title: title.slice(0, 45),
      components: fields.map(([custom_id, label]) => ({
        type: 1,
        components: [
          {
            type: 4,
            custom_id,
            label,
            style: 1,
            required: true,
            max_length: 32,
          },
        ],
      })),
    },
  };
}
type Result = { response: object; next?: Patch };
export function handleInteraction(
  run: ReturnType<typeof roomConsole>,
  p: Patch,
  user: string,
  player: number,
  paused: boolean,
  event: Interaction,
): Result {
  const d = run.data,
    coach = d.coaches.find((c) => c.id === player);
  if (d.staging || !coach || d.warning)
    throw new ReviewError(
      "The current week is unavailable. Check the league hub.",
    );
  if (p.discordReceipts?.includes(event.id))
    return { response: privateReply("Already saved in preview.") };
  const data = event.data;
  const weekly = weekButtons(d.season, d.stage);
  const open = d.lines.filter((m) => m.status === "open" && m.marketLine);
  const games = open.map((m) => ({
    m,
    buttons: gameButtons(d.season, d.stage, m),
  }));
  if (event.type === 2) {
    if (["rta", "status", "extension"].includes(data?.name ?? ""))
      return {
        response: privateReply(
          [
            d.label,
            coach.team + " · " + (coach.ready ? "Ready" : "Waiting"),
            d.ready + "/" + d.coaches.length + " ready",
            "Advance · " + d.window,
          ].join("\n"),
          weekly,
        ),
      };
    if (data?.name === "lines" || data?.name === "kickoff") {
      const option = data.options
        ?.find((o) => o.name === "team")
        ?.value?.trim()
        .toLowerCase();
      const g =
        games.find(({ m }) =>
          [m.away, m.home].some((team) =>
            option ? team.toLowerCase() === option : team === coach.team,
          ),
        ) ?? (!option && data.name === "lines" ? games[0] : undefined);
      if (!g)
        return {
          response: privateReply("No confirmed open game for this team."),
        };
      const { m, buttons } = g;
      const participant = [m.away, m.home].includes(coach.team);
      const controls = [
        ...(participant && !m.votes.length ? buttons.slice(0, 1) : []),
        ...(!paused ? buttons.slice(1) : []),
      ];
      return {
        response: privateReply(
          [
            m.away + " at " + m.home + " · " + m.display,
            m.kickoff
              ? "Kickoff <t:" + Math.floor(Date.parse(m.kickoff) / 1000) + ":F>"
              : "Kickoff TBD",
            paused
              ? "Picks paused"
              : "Play credits only · Spread, moneyline, total",
          ].join("\n"),
          controls,
        ),
      };
    }
  }
  const id = data?.custom_id;
  const control = [
    ...weekly.flat(),
    ...games.flatMap((g) => g.buttons.flat()),
  ].find((b) => b.custom_id === id);
  if (!id || !control || ![3, 5].includes(event.type))
    throw new ReviewError(
      "Expired control. Open the current week and try again.",
    );
  const action = id.split(":")[3];
  if (action === "pick" && paused) throw new ReviewError("Picks are paused.");
  if (event.type === 3 && action !== "ready") {
    if (action === "kickoff")
      return {
        response: modal(id, "Schedule kickoff", [
          ["time", "YYYY-MM-DD HH:MM (24 hour)"],
          ["zone", "ET, CT, MT or PT"],
        ]),
      };
    if (action === "request")
      return {
        response: modal(id, "Request extension", [
          ["date", "Through date (YYYY-MM-DD)"],
        ]),
      };
    return {
      response: modal(id, control.label, [
        ["stake", "Confirm stake in play credits"],
      ]),
    };
  }
  if (action === "ready" && event.type !== 3)
    throw new ReviewError("Use the ready button.");
  const field = (name: string) =>
    data?.components
      ?.flatMap((row) => row.components ?? [])
      .find((c) => c.custom_id === name)
      ?.value.trim() ?? "";
  const input: Input = { action: "discord", control: id, player };
  if (action === "kickoff") {
    input.value = field("time").replace(" ", "T");
    input.zone = field("zone").toUpperCase();
  }
  if (action === "request") input.value = field("date");
  if (action === "pick") input.stake = Number(field("stake"));
  const next = run.apply(input, user);
  next.discordReceipts = [event.id, ...(p.discordReceipts ?? [])].slice(0, 300);
  return {
    next,
    response: privateReply(
      coach.team +
        " · " +
        control.label +
        " saved" +
        (input.stake ? " · " + input.stake + " credits" : "") +
        ".",
    ),
  };
}
