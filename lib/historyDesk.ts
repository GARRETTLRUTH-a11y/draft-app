export type Kind = "season" | "hall";
export const sections = { season: "Season Summary", hall: "CFB Hall of Fame" };
export const paths = {
  season: "/history#season-summary",
  hall: "/history#cfb-hall-of-fame",
};
export type Fields = { year: string; title: string; body: string };
export type Story = Fields & {
  id: string;
  kind: Kind;
  author: string;
  created: string;
  photos?: string[];
  source?: string;
  missing?: number;
  published?: string;
  updatedBy?: string;
};
export type Proposal = Story & {
  status: "pending" | "approved" | "returned";
  user?: string;
  target?: string;
  base?: string;
  reason?: string;
  decided?: string;
};
export type Desk = {
  version: number;
  published: Story[];
  requests: Proposal[];
};
export type Actor = { owner: boolean; id: string; name: string };
export type WeeklyNotice = {
  label: string;
  count: number;
  detail: string;
  url: string;
};
export type DeskView = {
  owner: boolean;
  version: number;
  stories: Story[];
  queue: Omit<Proposal, "user">[];
  notices: WeeklyNotice[];
  images: Record<string, string>;
};
export class Invalid extends Error {}
export class Changed extends Error {}
export const limits = { title: 150, year: 50, body: 12000 };
function fields(input: Fields) {
  const { title, year, body } = input || {};
  for (const key of ["title", "year", "body"] as const) {
    if (
      typeof input?.[key] !== "string" ||
      input[key].length > limits[key] ||
      (!input[key].trim() && key !== "year")
    )
      throw new Invalid("Enter a title and description within the limits.");
  }
  return { title: title.trim(), year: year.trim(), body: body.trim() };
}
export type DeskAction =
  | {
      action: "submit";
      kind: Kind;
      fields: Fields;
      target?: string;
      base?: string;
    }
  | {
      action: "approve" | "return";
      ids: string[];
      fields?: Fields;
      reason?: string;
    }
  | { action: "archive"; id: string }
  | { action: "reopen"; id: string };
export function apply(
  input: Desk,
  actor: Actor,
  a: DeskAction,
  now = new Date().toISOString(),
): Desk {
  if (!a || typeof a !== "object") throw new Invalid("Missing request.");
  const d = structuredClone(input);
  d.version++;
  if (a.action === "submit") {
    if (a.kind !== "season" && a.kind !== "hall")
      throw new Invalid("Choose an archive.");
    const data = fields(a.fields);
    const prior = d.published.find((s) => s.id === a.target);
    if (
      a.target &&
      (!prior || a.kind !== prior.kind || a.base !== prior.published)
    )
      throw new Changed(
        "The published entry changed. Refresh and review it first.",
      );
    const own = d.requests.filter(
      (r) => r.user === actor.id && r.status === "pending",
    );
    if (!actor.owner && own.length >= 12)
      throw new Invalid("You have 12 submissions awaiting review.");
    if (
      own.some(
        (r) =>
          r.kind === a.kind &&
          r.target === prior?.id &&
          r.title === data.title &&
          r.year === data.year &&
          r.body === data.body,
      )
    )
      throw new Invalid("This submission is already waiting for review.");
    if (
      prior &&
      prior.title === data.title &&
      prior.year === data.year &&
      prior.body === data.body
    )
      throw new Invalid("Make a change before submitting.");
    d.requests.unshift({
      ...data,
      kind: a.kind,
      id: crypto.randomUUID(),
      author: actor.name,
      user: actor.id,
      created: now,
      status: "pending",
      target: prior?.id,
      base: prior?.published,
    });
    return d;
  }
  if (!actor.owner) throw new Invalid("Commissioner access required.");
  if (a.action === "reopen") {
    const row = d.requests.find(
      (r) => r.id === a.id && r.status === "returned",
    );
    if (!row) throw new Changed("Entry is no longer available.");
    row.status = "pending";
    delete row.decided;
    delete row.reason;
    return d;
  }
  if (a.action === "archive") {
    const index = d.published.findIndex((s) => s.id === a.id);
    if (index < 0) throw new Changed("Entry no longer published.");
    const [removed] = d.published.splice(index, 1);
    d.requests.unshift({
      ...removed,
      id: crypto.randomUUID(),
      published: undefined,
      status: "returned",
      reason: "Removed from the archive",
      decided: now,
    });
    return d;
  }
  if (
    !["approve", "return"].includes(a.action) ||
    !Array.isArray(a.ids) ||
    !a.ids.length ||
    a.ids.length > 100 ||
    (a.fields && a.ids.length !== 1)
  )
    throw new Invalid("Select entries to review.");
  for (const id of a.ids) {
    const r = d.requests.find(
      (row) => row.id === id && row.status === "pending",
    );
    if (!r) throw new Changed("Already reviewed. Refresh your inbox.");
    if (a.ids.length > 1 && (!r.source || r.user))
      throw new Invalid("Review member submissions individually.");
    r.decided = now;
    if (a.action === "return") {
      r.reason =
        typeof a.reason === "string" ? a.reason.trim().slice(0, 600) : "";
      r.status = "returned";
      continue;
    }
    const prior = d.published.find((s) => s.id === r.target);
    if (r.target && (!prior || prior.published !== r.base))
      throw new Changed(
        "This suggestion is based on an older entry. Return it for revision.",
      );
    const data = a.fields
      ? fields(a.fields)
      : { title: r.title, year: r.year, body: r.body };
    const original = prior || r;
    const story: Story = {
      ...data,
      id: original.id,
      kind: r.kind,
      author: original.author,
      created: original.created,
      source: original.source,
      photos: original.photos,
      missing: original.missing,
      updatedBy: prior ? r.author : undefined,
      published: now,
    };
    r.status = "approved";
    if (prior) d.published[d.published.indexOf(prior)] = story;
    else d.published.unshift(story);
  }
  return d;
}
export function visible(d: Desk, actor: Actor): DeskView {
  return {
    version: d.version,
    owner: actor.owner,
    stories: d.published,
    notices: [],
    images: {},
    queue: d.requests
      .filter((r) => actor.owner || r.user === actor.id)
      .map((row) => {
        const copy = { ...row };
        delete copy.user;
        return copy;
      }),
  };
}
