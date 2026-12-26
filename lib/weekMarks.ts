import { roleIcon } from "./schoolRoles";
import { schoolLogoId } from "./schoolLogos";
import type { SeasonData } from "./season";
import { CFB_TEAMS } from "./cfbTeams";
import { teamKey } from "./dynasty";
import { ReviewError } from "./dynasty";
export async function marks(room: SeasonData, create = false) {
  const app = process.env.DISCORD_APPLICATION_ID?.trim();
  if (!app || !/^\d+$/.test(app))
    throw new ReviewError("Check the Discord application.");
  const url = "https://discord.com/api/v10/applications/" + app + "/emojis";
  const headers = {
    Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN!.trim(),
    "Content-Type": "application/json",
  };
  const read = async () => {
    const r = await fetch(url, {
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok)
      throw new ReviewError(
        "Discord emoji inventory unavailable (" + r.status + ").",
      );
    return (await r.json()).items as { name: string; id: string }[];
  };
  let items = await read();
  const teams = CFB_TEAMS.filter(
    (t) =>
      room.players.some((p) => teamKey(p.team) === teamKey(t.name)) &&
      schoolLogoId(t.name),
  );
  const key = (name: string) => "gd_" + teamKey(name);
  if (create)
    for (const t of teams
      .filter((t) => !items.some((i) => i.name === key(t.name)))
      .slice(0, 6)) {
      const image = await roleIcon(t.name);
      if (!image) continue;
      const r = await fetch(url, {
        headers,
        method: "POST",
        redirect: "error",
        body: JSON.stringify({ name: key(t.name), image }),
        signal: AbortSignal.timeout(6000),
      });
      if (r.status === 429) break;
      if (!r.ok)
        throw new ReviewError("Discord logo upload failed (" + r.status + ").");
    }
  if (create) items = await read();
  const result: Record<string, string> = {};
  for (const t of teams) {
    const e = items.find((i) => i.name === key(t.name) && /^\d+$/.test(i.id));
    if (e) result[t.name] = "<:" + e.name + ":" + e.id + ">";
  }
  return result;
}
