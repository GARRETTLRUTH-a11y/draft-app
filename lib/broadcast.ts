import type { SeasonData } from "./season";
import { cpuMatch } from "./autopilot";
import { thisWeek } from "./playerWeek";
export function streamLink(content: string) {
  for (const raw of content.match(/https?:\/\/[^\s<>"`]+/gi) ?? []) {
    try {
      const url = new URL(raw.replace(/[).,!;\]}]+$/, ""));
      if (url.username || url.password || url.port) continue;
      const host = url.hostname.replace(/^(www|m|music)\./, "");
      const path = url.pathname.replace(/\/$/, "");
      if (
        host === "twitch.tv" &&
        /^\/[a-z\d_]{2,25}$/i.test(path) &&
        !/^\/(directory|downloads|settings|jobs|videos|clips|search|subscriptions|login|signup|inventory|products|turbo|wallet)$/i.test(
          path,
        )
      )
        return {
          provider: "Twitch" as const,
          url: "https://www.twitch.tv" + path,
        };
      const id =
        host === "youtu.be"
          ? path.slice(1)
          : host === "youtube.com"
            ? path === "/watch"
              ? url.searchParams.get("v")
              : path.match(/^\/(?:live|embed)\/([\w-]+)$/)?.[1]
            : null;
      if (
        (id && /^[\w-]{11}$/.test(id)) ||
        (host === "youtube.com" &&
          /^\/(?:@[\w.-]+|(?:channel|user|c)\/[\w.-]+)\/live$/i.test(path))
      )
        return {
          provider: "YouTube" as const,
          url: "https://www.youtube.com" + (id ? "/watch?v=" + id : path),
        };
    } catch {
      continue;
    }
  }
  return null;
}

export function featuredStreams(room: SeasonData, now: number) {
  return (room.genesisPicks?.matchups ?? [])
    .flatMap((m) => {
      const live = m.watch?.stream;
      if (
        !live ||
        m.status !== "locked" ||
        m.ruling ||
        m.watch?.delayed ||
        m.watch?.review ||
        m.watch?.candidate ||
        !thisWeek(room, m) ||
        cpuMatch(room, m) ||
        !Number.isFinite(live.at) ||
        now - live.at > 150 * 60000 ||
        live.at > now + 5000
      )
        return [];
      const link = streamLink(live.url);
      return link && link.url === live.url
        ? [{ ...link, at: live.at, game: m }]
        : [];
    })
    .sort((a, b) => b.at - a.at);
}
