import { checkEdition, endLine } from "./editionSeal";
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
  const owned = messages
    .filter(
      (m) =>
        m.author.id === app &&
        m.author.bot &&
        !m.webhook_id &&
        m.channel_id === channel,
    )
    .reverse();
  const starts = owned.filter((m) => m.content.startsWith(titles[0] + "\n"));
  if (starts.length !== 1) return [];
  const start = owned.indexOf(starts[0]);
  const end = owned.findIndex(
    (m, i) =>
      i >= start &&
      m.content.endsWith(endLine) &&
      m.content.includes("/sportscenter?week=" + (week - 1) + "#edition-"),
  );
  const modern = end >= start;
  const candidates = modern
    ? owned.slice(start, end + 1)
    : owned.filter((m) => titles.includes(m.content.split("\n")[0]));
  if (modern && !checkEdition(candidates.map((m) => m.content))) return [];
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
    else if (modern && index === -1 && phase) continue;
    else if (!((index === 1 && phase === 1) || (index === 3 && phase === 2)))
      return [];
  }
  return phase === 2 &&
    candidates.some((m) => m.content.includes("[Genesis SportsCenter]")) &&
    (modern ||
      candidates
        .at(-1)
        ?.content.includes("/sportscenter?week=" + (week - 1) + ">)"))
    ? candidates.map((m) => ({ id: m.id, content: m.content }))
    : [];
}

export type ArchivedEdition = {
  weekly: string;
  old: { id: string; content: string }[];
  parts: string[];
};

// Only resume a cleanup when every replacement is already present in order.
// Reconstruct missing originals from the archive for validation only.
export function pendingCleanup(
  messages: EditionPost[],
  backup: ArchivedEdition,
  app: string,
  channel: string,
  year: number,
  week: number,
) {
  const { old, parts } = backup;
  if (
    backup.weekly !== channel ||
    !old.length ||
    !parts.length ||
    old.length + parts.length > 50
  )
    return;
  const ids = new Set(old.map((m) => m.id));
  if (
    ids.size !== old.length ||
    old.some(
      (m, i) =>
        !/^\d{16,21}$/.test(m.id) ||
        (i > 0 && BigInt(m.id) <= BigInt(old[i - 1].id)),
    )
  )
    return;
  const live = messages.filter(
    (m) =>
      m.channel_id === channel &&
      m.author.bot &&
      m.author.id === app &&
      !m.webhook_id,
  );
  const fresh = live
    .filter((m) => BigInt(m.id) > BigInt(old.at(-1)!.id))
    .reverse();
  if (
    fresh.length !== parts.length ||
    fresh.some((m, i) => m.content !== parts[i] || m.edited_timestamp)
  )
    return;
  const remaining = live.filter((m) => ids.has(m.id));
  if (!remaining.length) return;
  const rebuilt = old
    .map(
      (m) =>
        remaining.find((r) => r.id === m.id) ?? {
          ...m,
          channel_id: channel,
          author: { id: app, bot: true },
          type: 0,
        },
    )
    .reverse();
  const checked = editionPosts(rebuilt, app, channel, year, week);
  if (
    checked.length !== old.length ||
    checked.some((m, i) => m.id !== old[i].id || m.content !== old[i].content)
  )
    return;
  return {
    fresh,
    remaining: old.filter((m) => remaining.some((r) => r.id === m.id)),
  };
}
