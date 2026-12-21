import { periodHeading, type SeasonData } from "./season";
import { genesisRoom, weeklyRelease } from "./genesisRelease";
import { isGenesisPreview } from "./previewScope";
import { checkBot } from "./launchRoster";

type Candidate = {
  id: string;
  author?: { id: string };
  timestamp: string;
  content?: string;
  components?: { components?: { custom_id?: string }[] }[];
};
type Room = Pick<SeasonData, "seasonYear" | "currentWeek" | "periodLabel">;

// Never expose message content or user data. A partial history cannot
// establish that nothing was sent. Only confirm a matching bot post.
export function matchPrompt(messages: Candidate[], app: string, room: Room) {
  const title = periodHeading(
    room.periodLabel,
    room.currentWeek,
    room.seasonYear,
  );
  const prompt = messages.find(
    (m) =>
      m.author?.id === app &&
      /^[1-9]\d{15,20}$/.test(m.id) &&
      Number.isFinite(Date.parse(m.timestamp)) &&
      m.content
        ?.split(/\r?\n/)
        .some((line) => line === "# " + title || line === "# ⏰ " + title) &&
      m.components?.some((row) =>
        row.components?.some((b) => b.custom_id === "ready:" + genesisRoom),
      ),
  );
  return prompt ? { postedAt: prompt.timestamp } : null;
}

export async function promptStatus(
  id: string,
  room: Room,
  bot: Awaited<ReturnType<typeof checkBot>>,
) {
  const label = periodHeading(
    room.periodLabel,
    room.currentWeek,
    room.seasonYear,
  );
  const { DISCORD_CHANNEL_ID, DISCORD_APPLICATION_ID, DISCORD_BOT_TOKEN } =
    process.env;
  const channel = DISCORD_CHANNEL_ID?.trim();
  const unknown = { label, checked: false, postedAt: null };
  if (
    (!isGenesisPreview() && !weeklyRelease()) ||
    id !== genesisRoom ||
    !bot?.endpoint ||
    !channel ||
    !/^\d{16,21}$/.test(channel) ||
    !DISCORD_APPLICATION_ID ||
    !DISCORD_BOT_TOKEN
  )
    return unknown;
  try {
    const response = await fetch(
      "https://discord.com/api/v10/channels/" + channel + "/messages?limit=25",
      {
        method: "GET",
        headers: { Authorization: "Bot " + DISCORD_BOT_TOKEN.trim() },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(4500),
      },
    );
    if (!response.ok) return unknown;
    const match = matchPrompt(
      await response.json(),
      DISCORD_APPLICATION_ID.trim(),
      room,
    );
    return { label, checked: true, postedAt: match?.postedAt ?? null };
  } catch {
    return unknown;
  }
}
