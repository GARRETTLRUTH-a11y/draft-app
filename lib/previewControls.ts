import { getCache } from "@vercel/functions";
import { isGenesisPreview } from "./previewScope";

export const switches = [
  "weekly",
  "newsroom",
  "recruiting",
  "sportsbook",
  "picks",
] as const;
export type Switch = (typeof switches)[number];
export type Pauses = Record<Switch, number>;
export const running: Pauses = {
  weekly: 0,
  newsroom: 0,
  recruiting: 0,
  sportsbook: 0,
  picks: 0,
};
type Scope = { league: number; id: string; room: { seasonYear: number } };
export const weeklyKey = (league: number, id: string) =>
  "genesis-preview-v2-" + league + "-" + id;
export const recruitingKey = (league: number, id: string, season: number) =>
  "genesis-preview-recruiting-v1-" + league + "-" + id + "-" + season;
function key(scope: Scope, setting: Switch) {
  if (!isGenesisPreview()) throw Error("Not a preview");
  return [
    "genesis-preview-pause-v1",
    scope.league,
    scope.id,
    scope.room.seasonYear,
    setting,
  ].join("-");
}
export async function getPause(
  scope: Scope,
  setting: Switch,
  now = Date.now(),
) {
  const value = await getCache().get(key(scope, setting));
  return typeof value === "number" && value > now ? value : 0;
}
export async function readPauses(scope: Scope): Promise<Pauses> {
  const result = { ...running };
  await Promise.all(
    switches.map(async (name) => {
      result[name] = await getPause(scope, name);
    }),
  );
  return result;
}
// One key per switch prevents concurrent changes to unrelated jobs from colliding.
export async function setPause(scope: Scope, setting: Switch, paused: boolean) {
  const until = paused ? Date.now() + 86400000 : 0;
  await getCache().set(key(scope, setting), until, { ttl: 86400 });
  if ((await getPause(scope, setting)) !== until)
    throw Error("Unable to confirm preview setting");
  return until;
}
export function validUpdate(
  v: unknown,
  season: number,
): v is { setting: Switch; paused: boolean; season: number } {
  if (typeof v !== "object" || !v || Array.isArray(v)) return false;
  const item = v as Record<string, unknown>;
  return (
    Object.keys(item).length === 3 &&
    item.season === season &&
    typeof item.paused === "boolean" &&
    switches.includes(item.setting as Switch)
  );
}
