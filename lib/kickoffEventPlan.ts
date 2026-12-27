import type { GenesisPickMatchup as Game } from "./season";
export type Event = {
  id: string;
  creator_id: string;
  entity_type: number;
  status: number;
  scheduled_start_time: string;
  entity_metadata?: { location?: string };
  image?: string;
  name: string;
};
export function eligibleKickoff(g: Game) {
  return (
    (g.status === "open" || g.status === "locked") &&
    !g.cpuOnly &&
    !g.watch?.delayed &&
    !g.watch?.candidate &&
    !g.ruling &&
    g.threadPlan !== "force" &&
    g.threadPlan !== "sim" &&
    Number.isFinite(Date.parse(g.scheduledKickoffAt || ""))
  );
}
export function action(g: Game, event: Event | undefined, now: number) {
  const at = Date.parse(g.scheduledKickoffAt || "");
  if (!eligibleKickoff(g)) return event ? "close" : "skip";
  if (event?.status === 2 && at > now + 60000) return "close";
  if (at > now) {
    if (!event) return at - now > 5000 ? "create" : "skip";
    if (
      event.status === 1 &&
      (Date.parse(event.scheduled_start_time) !== at || !event.image)
    )
      return "update";
  }
  if (
    now >= at &&
    now - at < 120000 &&
    !g.discordKickoff?.notified &&
    !(g.watch?.stream && g.watch.stream.at < at - 15 * 60000)
  )
    return "notify";
  return "skip";
}
export function owned(e: Event, bot: string, guild: string, thread: string) {
  return (
    e.creator_id === bot &&
    e.entity_type === 3 &&
    [1, 2].includes(e.status) &&
    e.name.startsWith("🏈 ") &&
    e.entity_metadata?.location ===
      "https://discord.com/channels/" + guild + "/" + thread
  );
}
