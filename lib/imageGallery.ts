import { CFB_TEAMS } from "./cfbTeams";

export const themes = [
  "Game day",
  "Rivalries",
  "Champions",
  "Recruiting",
  "Coaches",
  "League life",
] as const;
export type Photo = {
  sourceBatch?: "gameday-20261227" | "gameday-live";
  originChannel?: string;
  evidence?: "metadata" | "filename" | "visual";
  id: string;
  message: string;
  date: string;
  author: string;
  caption: string;
  width: number;
  height: number;
  season: string;
  team: string;
  category: string;
  status: "published" | "pending" | "hidden";
};
export type Gallery = {
  guild: string;
  channel: string;
  name: string;
  photos: Photo[];
  auto: boolean;
  oldest?: string;
  newest?: string;
  complete: boolean;
  seen: string[];
  failed: Record<string, number>;
  skipped: number;
};
export type View = {
  today?: string;
  photos: Photo[];
  owner: boolean;
  auto: boolean;
  name: string;
  importing: boolean;
  skipped: number;
  urls: Record<string, string>;
  revision: number;
};
export const validId = (id: string) =>
  typeof id === "string" && /^\d{16,21}$/.test(id);
export function tags(caption: string) {
  const category =
    /\b(recruits?|recruiting|signing day|portal|commits?)\b/i.test(caption)
      ? "Recruiting"
      : /\b(trophy|champs?|champion(ship)?s?|natty|title)\b/i.test(caption)
        ? "Champions"
        : /\b(rivals?|rivalry|rematch|revenge)\b/i.test(caption)
          ? "Rivalries"
          : /\b(coach(es)?|fired|hot seat)\b/i.test(caption)
            ? "Coaches"
            : /\b(week|game ?day|kickoff|vs|final|touchdown|score)\b/i.test(
                  caption,
                )
              ? "Game day"
              : "League life";
  const text = " " + caption.toLowerCase().replace(/[^a-z0-9&]+/g, " ") + " ";
  const team =
    CFB_TEAMS.filter((t) =>
      text.includes(" " + t.name.toLowerCase() + " "),
    ).sort((a, b) => b.name.length - a.name.length)[0]?.name || "";
  return { category, team, season: caption.match(/\b20[2-9]\d\b/)?.[0] || "" };
}
export function visibleImages(g: Gallery, owner: boolean) {
  return g.photos
    .filter((p) => owner || p.status === "published")
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}
export type Edit =
  | { action: "hideSelected" | "republishSelected"; ids: string[] }
  | {
      action: "review";
      id: string;
      status: Photo["status"];
      team: string;
      category: string;
      season: string;
      caption: string;
    }
  | { action: "mode"; auto: boolean }
  | { action: "publishPending" } | { action: "publishGameDay" };
export function editGallery(g: Gallery, edit: Edit) {
  if (edit?.action === "hideSelected" || edit?.action === "republishSelected") {
    const republish = edit.action === "republishSelected";
    const { ids } = edit;
    if (!Array.isArray(ids) || !ids.length || ids.length > g.photos.length)
      return false;
    const wanted = new Set(ids);
    if (wanted.size !== ids.length) return false;
    const targets = g.photos.filter((p) => wanted.has(p.id) && (p.status === "hidden") === republish);
    if (targets.length !== wanted.size) return false;
    for (const photo of targets) photo.status = republish ? "published" : "hidden";
    return true;
  }
  if (edit?.action === "mode" && typeof edit.auto === "boolean") {
    g.auto = edit.auto;
    return true;
  }
  if (edit?.action === "publishGameDay") {
    for (const p of g.photos)
      if (p.status === "pending" && p.sourceBatch === "gameday-20261227") p.status="published";
    return true;
  }
  if (edit?.action === "publishPending") {
    for (const p of g.photos)
      if (p.status === "pending") p.status = "published";
    return true;
  }
  if (edit?.action !== "review") return false;
  const p = g.photos.find((x) => x.id === edit.id);
  if (
    !p ||
    !["pending", "published", "hidden"].includes(edit.status) ||
    !themes.some((c) => c === edit.category) ||
    typeof edit.caption !== "string" ||
    edit.caption.length > 2000 ||
    typeof edit.season !== "string" ||
    !/^$|^20[2-9]\d$/.test(edit.season) ||
    (edit.team !== "" && !CFB_TEAMS.some((t) => t.name === edit.team))
  )
    return false;
  Object.assign(p, {
    caption: edit.caption.trim(),
    status: edit.status,
    team: edit.team,
    category: edit.category,
    season: edit.season,
  });
  return true;
}
