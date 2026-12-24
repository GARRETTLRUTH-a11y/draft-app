import type { CoachEvent, SeasonData } from "./season";
import { teamKey } from "./dynasty";
import {
  Changed,
  Invalid,
  fields,
  type Desk,
  type Actor,
  type Story,
  type Fields,
} from "./historyDesk";

export const coachBucket = "genesis-coach-uploads";
export const mediaTypes = {
  jpg: "image/jpeg",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
} as const;
export type Ext = keyof typeof mediaTypes;
export const maxPhotos = 6,
  maxVideo = 50 * 1024 * 1024,
  maxPhoto = 6 * 1024 * 1024;
export type Departure = {
  key: string;
  name: string;
  school: string;
  year: string;
  leftOn: string;
};
export const eventKey = (event: CoachEvent) =>
  event.player + "-" + Date.parse(event.at);
const norm = (name?: string) => name?.trim().toLowerCase().replace(/\s+/g, " ");
export function departureFor(room: SeasonData, event: CoachEvent): Departure {
  const log = room.coachEvents ?? [];
  const index = log.findLastIndex(
    (e) => e.action === event.action && eventKey(e) === eventKey(event),
  );
  const before = index < 0 ? [event] : log.slice(0, index + 1);
  const jobs = before.filter((e) => e.player === event.player);
  const schools: string[] = [];
  function add(name?: string | null) {
    if (name?.trim() && teamKey(name) !== teamKey(schools.at(-1)))
      schools.push(name.trim());
  }
  // Only use dated legacy results before the tracked job log. Names can be reused.
  const unique =
    !log.some(
      (e) => norm(e.name) === norm(event.name) && e.player !== event.player,
    ) &&
    !room.players.some(
      (p) => p.id !== event.player && norm(p.name) === norm(event.name),
    );
  if (unique && jobs[0]?.action !== "add") {
    const legacy = new Map<number, Map<string, string>>();
    const collect = (year?: number, coach?: string, school?: string) => {
      if (
        !year ||
        year >= jobs[0].year ||
        norm(coach) !== norm(event.name) ||
        !school?.trim()
      )
        return;
      const yearTeams = legacy.get(year) ?? new Map<string, string>();
      yearTeams.set(teamKey(school), school);
      legacy.set(year, yearTeams);
    };
    for (const g of room.genesisHistory?.games ?? []) {
      collect(g.seasonYear, g.playerA, g.teamA);
      collect(g.seasonYear, g.playerB, g.teamB);
    }
    for (const a of room.genesisHistory?.postseasonAchievements ?? [])
      collect(a.seasonYear, a.player, a.team);
    for (const [, teams] of [...legacy].sort(([a], [b]) => a - b))
      if (teams.size === 1) add([...teams.values()][0]);
  }
  for (const job of jobs) {
    add(job.from);
    add(job.to);
  }
  return {
    key: eventKey(event),
    name: event.name,
    school: schools.join(", "),
    year: [event.year, event.label].filter(Boolean).join(" · ").slice(0, 50),
    leftOn: new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(event.at)),
  };
}

export function checkDeparture(
  actor: Actor,
  room: SeasonData,
  desk: Desk,
  key: string,
) {
  if (!actor.owner) throw new Invalid("Commissioner access required.");
  const event = room.coachEvents?.find(
    (e) => e.action === "delete" && eventKey(e) === key,
  );
  if (!event || !/^\d+-\d{13}$/.test(key))
    throw new Invalid("Choose a recorded departure from Coaching History.");
  if (desk.published.some((s) => s.departure === key))
    throw new Changed("This departure is already in the Coach Graveyard.");
  return event;
}
export function mediaExt(path: string): Ext {
  return path.split(".").at(-1) as Ext;
}
export function validMedia(key: string, path: string) {
  return (
    typeof key === "string" &&
    /^\d+-\d{13}$/.test(key) &&
    typeof path === "string" &&
    path.startsWith(key + "/") &&
    /^\d+-\d{13}\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(jpg|mp4|mov|webm)$/.test(
      path,
    )
  );
}
export function verifyMediaList(key: string, paths: string[]) {
  if (
    !Array.isArray(paths) ||
    paths.length > maxPhotos + 1 ||
    new Set(paths).size !== paths.length ||
    paths.some((p) => !validMedia(key, p))
  )
    throw new Invalid("Choose the attachments again.");
  const photos = paths.filter((p) => mediaExt(p) === "jpg").length;
  if (photos > maxPhotos || paths.length - photos > 1)
    throw new Invalid("Add up to six photos and one video.");
}
export function publishDeparture(
  actor: Actor,
  room: SeasonData,
  desk: Desk,
  input: { key: string; fields: Fields; media: string[] },
  now = new Date().toISOString(),
): Desk {
  const event = checkDeparture(actor, room, desk, input.key);
  verifyMediaList(input.key, input.media);
  const data = fields({ ...input.fields, title: event.name }, "graveyard");
  const story: Story = {
    ...data,
    id: crypto.randomUUID(),
    author: actor.name,
    created: now,
    published: now,
    kind: "graveyard",
    departure: input.key,
    media: input.media,
  };
  return {
    ...desk,
    version: desk.version + 1,
    published: [story, ...desk.published],
  };
}
