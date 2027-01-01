import { gameDay, validId } from "./discordActivity";
export const switches = {
  briefing: "Morning DM to commissioner",
  evidence: "Scheduling reviews",
  nicknames: "Enforce nicknames",
  roles: "Repair mapped team roles",
  news: "Breaking news",
  records: "Record alerts",
  upsets: "Upset alerts",
  profile: "/profile",
  h2h: "/h2h",
  matchup: "/matchup",
  rules: "/rules",
  report: "/report and private tickets",
  rta: "/rta and ready buttons",
  schedule: "/schedule and /kickoff",
  stream: "/stream",
  final: "/final",
  nominate: "/nominate",
  picks: "Discord pick entries",
  newCoach: "Coach onboarding DMs",
  claims: "Role sync on claims and transfers",
  proposals: "Kickoff suggestions from chat",
  events: "Discord kickoff events",
  titles: "Update game thread names",
  headers: "Refresh matchup cards",
  archive: "Archive finished game threads",
  media: "Sync game media",
  film: "Film Room deliveries",
  gallery: "Daily gallery posts",
  preview: "Weekly preview delivery",
  recruiting: "Recruiting delivery",
  invites: "Outside invite protection",
};
export type Toggle = keyof typeof switches;
export const initial = {
  briefing: true,
  evidence: true,
  nicknames: false,
  roles: false,
  news: false,
  records: true,
  upsets: true,
  profile: true,
  h2h: true,
  matchup: true,
  rules: true,
  report: true,
  rta: true,
  schedule: true,
  stream: true,
  final: true,
  nominate: true,
  picks: true,
  newCoach: true,
  claims: true,
  proposals: true,
  events: true,
  titles: true,
  headers: true,
  archive: true,
  media: true,
  film: true,
  gallery: true,
  preview: true,
  recruiting: true,
  invites: true,
  hour: 8,
  minute: 0,
  threshold: 7,
  newsChannel: gameDay as string,
  style: "team-first" as string,
  grace: 24,
  recordMinimum: 10,
} satisfies Record<Toggle, boolean> & Record<string, unknown>;
export type Options = {
  [K in keyof typeof initial]: (typeof initial)[K] extends boolean
    ? boolean
    : (typeof initial)[K];
};
export const validOptions = (v: unknown): v is Options => {
  if (!v || typeof v !== "object") return false;
  const x = v as Options;
  return (
    Object.keys(x).length === Object.keys(initial).length &&
    (Object.keys(initial) as (keyof Options)[]).every(
      (k) => typeof x[k] === typeof initial[k]
    ) &&
    validId(x.newsChannel) &&
    ["team-first", "coach-first"].includes(x.style) &&
    [x.hour, x.minute, x.grace, x.threshold, x.recordMinimum].every(
      Number.isInteger
    ) &&
    x.hour >= 0 &&
    x.hour <= 23 &&
    [0, 15, 30, 45].includes(x.minute) &&
    x.grace >= 6 &&
    x.grace <= 72 &&
    x.threshold >= 1 &&
    x.threshold <= 35 &&
    x.recordMinimum >= 5 &&
    x.recordMinimum <= 100
  );
};
export type Config = { version: number; options: Options; newsSince: number };
export const kinds = [
  "Note",
  "Warning",
  "Strike",
  "Suspension",
  "Correction",
] as const;
export type Ticket = {
  id: string;
  from: string;
  author: string;
  text: string;
  at: number;
  closed: boolean;
  replies: {
    id: string;
    text: string;
    at: number;
    by: "coach" | "commissioner";
  }[];
};
export type Entry = {
  id: string;
  who: string;
  name: string;
  at: number;
  kind: (typeof kinds)[number];
  text: string;
  ticket?: string;
};
export type Cases = { tickets: Ticket[]; entries: Entry[] };
export type Review = {
  game: string;
  thread: string;
  note: string;
  details: string[];
};
export type Person = {
  name: string;
  team: string;
  id: string;
  expected: string;
  current: string;
  missing: string;
  extra: string[];
  issue: string;
  canNick: boolean;
};
export type Snapshot = {
  brief: string;
  reviews: Review[];
  people: Person[];
  headlines: string[];
  week: string;
};
export type Delivery = {
  key: string;
  at: number;
  state: "sending" | "sent" | "failed";
  title: string;
};
export type Desk = Config & {
  deliveries: Delivery[];
  cases?: Cases;
  snapshot?: Snapshot;
};
export const clock = (now: number) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const val = (kind: string) => parts.find((x) => x.type === kind)!.value;
  return {
    date: [val("year"), val("month"), val("day")].join("-"),
    minutes: Number(val("hour")) * 60 + Number(val("minute")),
  };
};
export function dueBrief(now: number, opts: Options) {
  const t = clock(now),
    delta = t.minutes - opts.hour * 60 - opts.minute;
  return opts.briefing && delta >= 0 && delta < 45 ? "brief-" + t.date : "";
}
export function nickname(team: string, name: string, style: string) {
  const tidy = (s: string) => s.replace(/[\r\n\t@<>]/g, "").trim();
  const school = tidy(team),
    coach = tidy(name);
  const shortened = Array.from(coach)
    .slice(0, Math.max(0, 29 - Array.from(school).length))
    .join("");
  if (!shortened || !school) return "";
  return (
    style === "team-first" ? [school, shortened] : [shortened, school]
  ).join(" | ");
}
export const url =
  "https://genesiscfb.vercel.app/commissioner#discord-settings";
