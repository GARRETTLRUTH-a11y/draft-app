import {
  markets,
  offer,
  priceLabel,
  type Offer,
  type prices,
} from "./sportsbook";

export const destinations = [
  "weekly",
  "matchups",
  "results",
  "recruiting",
  "draft",
] as const;
export type Destination = (typeof destinations)[number];
export type Dispatch = {
  name: string;
  time: string;
  text: string;
  channel?: Destination;
  thread?: string;
  teams?: string[];
  controls?: Control[][];
};
type Control = { label: string; custom_id: string };
export const safeText = (s: string) => s.replace(/@/g, "＠");
export const weekButtons = (year: number, stage: number) => [
  [
    { label: "I’m ready", custom_id: `gd:${year}:${stage}:ready` },
    { label: "Request extension", custom_id: `gd:${year}:${stage}:request` },
  ],
];
type Game = {
  key: string;
  away: string;
  home: string;
  kickoff?: string;
  marketLine?: ReturnType<typeof prices> | null;
};
export function kickoffButton(
  year: number,
  stage: number,
  g: Pick<Game, "key" | "kickoff">,
) {
  return {
    label: g.kickoff ? "Reschedule" : "Set kickoff",
    custom_id: `gd:${year}:${stage}:kickoff:${g.key}:${g.kickoff ? Date.parse(g.kickoff) : 0}`,
  };
}
export function pickButton(year: number, stage: number, g: Game, o: Offer) {
  const label = (o.market === "total" ? "" : g[o.side] + " ") + priceLabel(o);
  return {
    label: safeText(label).slice(0, 80),
    custom_id: [
      "gd",
      year,
      stage,
      "pick",
      g.key,
      Date.parse(g.kickoff!),
      o.market,
      o.side,
      o.points,
      o.odds,
    ].join(":"),
  };
}
export function gameButtons(year: number, stage: number, g: Game) {
  const out = [[kickoffButton(year, stage, g)]];
  if (g.kickoff && g.marketLine)
    for (const m of markets)
      out.push(
        (["away", "home"] as const).map((side) =>
          pickButton(year, stage, g, offer(g.marketLine!, m, side)),
        ),
      );
  return out;
}
export function payloads(m: Dispatch) {
  const parts = [];
  let body = safeText(m.text);
  do {
    let end = Math.min(body.length, 1950);
    if (end < body.length) {
      const line = body.lastIndexOf("\n", end);
      if (line > 980) end = line;
      if (/[\uD800-\uDBFF]/.test(body[end - 1])) end--;
    }
    const content = body.slice(0, end);
    body = body.slice(end).trimStart();
    parts.push({
      content,
      allowed_mentions: { parse: [] as string[] },
      components: body
        ? []
        : (m.controls ?? []).map((row) => ({
            type: 1,
            components: row.map((b) => ({ type: 2, style: 2, ...b })),
          })),
    });
  } while (body);
  return parts;
}
export const zones = {
  ET: "America/New_York",
  CT: "America/Chicago",
  MT: "America/Denver",
  PT: "America/Los_Angeles",
};
// Round-trip each possible US offset to reject skipped or ambiguous DST times.
export function kickoffInstant(local: string, zone: string) {
  if (!Object.hasOwn(zones, zone) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local))
    return "";
  const date = Date.parse(local + ":00Z");
  if (!Number.isFinite(date)) return "";
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zones[zone as keyof typeof zones],
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const valid = [4, 5, 6, 7, 8]
    .map((h) => new Date(date + h * 3600000))
    .filter((d) => fmt.format(d).replace(" ", "T") === local);
  return valid.length === 1 ? valid[0].toISOString() : "";
}
