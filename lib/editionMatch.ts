export type EditionPost = {
  id: string;
  channel_id: string;
  author: { id: string; bot?: boolean };
  content: string;
  attachments?: unknown[];
  embeds?: unknown[];
  components?: unknown[];
  pinned?: boolean;
  type: number;
  webhook_id?: string;
  edited_timestamp?: string | null;
  reactions?: unknown[];
  thread?: unknown;
};
export function editionPosts(
  messages: EditionPost[],
  app: string,
  channel: string,
  year: number,
  week: number,
) {
  const first = "Week " + week + " preview · " + year;
  const recap = "Genesis SportsCenter • Week " + (week - 1) + " recap";
  const titles = [
    "# " + first,
    "## " + first + " · continued",
    "# " + recap,
    "## " + recap + " · continued",
  ];
  const candidates = messages
    .filter(
      (m) =>
        m.author.id === app &&
        m.author.bot &&
        !m.webhook_id &&
        m.channel_id === channel &&
        titles.includes(m.content.split("\n")[0]),
    )
    .reverse();
  let phase = 0;
  for (const m of candidates) {
    const index = titles.indexOf(m.content.split("\n")[0]);
    if (
      m.type !== 0 ||
      !/^\d{16,21}$/.test(m.id) ||
      m.pinned ||
      m.thread ||
      m.components?.length ||
      m.attachments?.length ||
      m.embeds?.length ||
      m.edited_timestamp ||
      m.reactions?.length
    )
      return [];
    if (index === 0 && phase === 0) phase = 1;
    else if (index === 2 && phase === 1) phase = 2;
    else if (!((index === 1 && phase === 1) || (index === 3 && phase === 2)))
      return [];
  }
  return phase === 2 &&
    candidates.some(m=>m.content.includes("[Genesis SportsCenter]")) &&
    candidates
      .at(-1)
      ?.content.includes("/sportscenter?week=" + (week - 1) + ">)")
    ? candidates.map((m) => ({ id: m.id, content: m.content }))
    : [];
}
