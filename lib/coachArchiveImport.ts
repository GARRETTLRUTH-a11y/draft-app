import { Changed, type Desk, type Story } from "./historyDesk";

// Commissioner-reviewed source records for the original coach archive.
// Read the text from private snapshots and leave the originals in review history.
export const records = [
  "1460274245589274808",
  "1460274288589410458",
  "1472426441735016620",
  "1472426877258830025",
  "1547754283947008092",
  "1547756076655452192",
  "1564450206399860889",
];
export function publishCoaches(input: Desk, now = new Date().toISOString()) {
  const d = structuredClone(input);
  function changed(): never {
    throw new Changed(
      "The original coach archive changed. Review the inbox again.",
    );
  }
  const rows = records.map((id) => {
    const found = d.requests.filter(
      (r) =>
        r.id === "discord-" + id &&
        r.source?.endsWith("/" + id) &&
        r.kind === "graveyard" &&
        r.status === "pending" &&
        !r.user &&
        !r.target,
    );
    if (found.length !== 1) changed();
    return found[0];
  });
  const [mention, group, feature, video, second, short, last] = rows;
  if (
    !/^@\S+$/.test(mention.body.trim()) ||
    !/^<@&\d+>$/.test(group.body.trim()) ||
    video.missing !== 1 ||
    video.author !== feature.author ||
    !video.title.toLowerCase().endsWith(".mov")
  )
    changed();
  const result: Story[] = [];
  function add(
    r: Story,
    title: string,
    school: string,
    raw: string,
    extra: Partial<Pick<Story, "film" | "handle">> = {},
  ) {
    const body = raw
      .replace(/^[ \t]*> ?/gm, "")
      .replace(/[ \t]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (
      !title ||
      !body ||
      !school ||
      [...result, ...d.published].some(
        (s) =>
          s.kind === "graveyard" &&
          s.title.trim().toLowerCase() === title.trim().toLowerCase(),
      )
    )
      changed();
    result.push({
      kind: "graveyard",
      id: crypto.randomUUID(),
      title: title.trim(),
      school: school.trim(),
      body,
      year: "",
      created: r.created,
      author: r.author,
      source: r.source,
      published: now,
      ...extra,
    });
  }
  const main = feature.body.match(
    /^([^\n()]+?)\s*\(TN,\s*Texas Tech\)\.\s*(\S+)\s*\n([\s\S]+?)\s*Remembering [^\n]+High School Career\s*$/im,
  );
  if (!main) changed();
  add(feature, main[1], "Tennessee, Texas Tech", main[3], {
    handle: main[2],
    film: records[3],
  });
  for (const r of [second, last]) {
    const item = r.body.match(
      /^([^\n()]+?)\s*\(([^\n()]+)\)\s*[—–-]\s*([\s\S]+)$/,
    );
    if (!item) changed();
    add(r, item[1], item[2], item[3]);
  }
  const lines = short.body
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(1);
  if (lines.length !== 3) changed();
  for (const line of lines) {
    const item = line.match(
      /^>\s*__([^()]+?)\s*\(([^()]+)\)\s*__\s*[-—–]\s*(.+)$/,
    );
    if (!item) changed();
    add(short, item[1], item[2], item[3]);
  }
  for (const r of rows) {
    r.decided = now;
    if (r === mention || r === group) {
      r.status = "returned";
      r.reason = "Mention only. No departure details.";
    } else r.status = "approved";
  }
  d.published.unshift(...result);
  d.version++;
  return d;
}
