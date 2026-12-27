export const archiveKinds = ["season", "hall", "graveyard"] as const;
export type Kind = (typeof archiveKinds)[number];
export const sections = {
  season: "Season Summary",
  hall: "CFB Hall of Fame",
  graveyard: "Coach Graveyard",
};
export const paths = {
  season: "/history#season-summary",
  hall: "/history#cfb-hall-of-fame",
  graveyard: "/history#coach-graveyard",
};
export type Fields = {
  year: string;
  title: string;
  body: string;
  school?: string;
  leftOn?: string;
};
export type Story = Fields & {
  id: string;
  kind: Kind;
  author: string;
  created: string;
  photos?: string[];
  coachLabels?: string[];
  source?: string;
  missing?: number;
  published?: string;
  updatedBy?: string;
  handle?: string;
  film?: string;
  departure?: string;
  media?: string[];
};
export type Proposal = Story & {
  status: "pending" | "approved" | "returned";
  user?: string;
  target?: string;
  base?: string;
  reason?: string;
  decided?: string;
  reviewedBy?: string;
};
export type Desk = {
  version: number;
  published: Story[];
  requests: Proposal[];
};
export type ManagedPage = "season" | "hall";
export type Actor = {
  manages?: ManagedPage;
  owner: boolean;
  id: string;
  name: string;
};
export type WeeklyNotice = {
  label: string;
  count: number;
  detail: string;
  url: string;
};
export type DeskView = {
  manages?: ManagedPage;
  owner: boolean;
  version: number;
  stories: Story[];
  queue: Omit<Proposal, "user">[];
  notices: WeeklyNotice[];
  images: Record<string, string>;
  originals?: Record<string, string>;
  files?: Record<string, { ext: string; url: string }[]>;
  uploads?: Record<string, string>;
  films?: Record<string, { url: string; poster?: string }>;
};
export class Invalid extends Error {}
export class Changed extends Error {}
export const limits = { title: 150, year: 50, body: 12000 };
export function fields(input: Fields, kind: Kind): Fields {
  const { title, year, body } = input || {};
  for (const key of ["title", "year", "body"] as const) {
    if (
      typeof input?.[key] !== "string" ||
      input[key].length > limits[key] ||
      (!input[key].trim() && key !== "year")
    )
      throw new Invalid("Enter a title and description within the limits.");
  }
  const common = { title: title.trim(), year: year.trim(), body: body.trim() };
  if (kind !== "graveyard") return common;
  const { school = "", leftOn = "" } = input;
  if (typeof school !== "string" || school.length > 500)
    throw new Invalid("Keep the school list within 500 characters.");
  if (
    typeof leftOn !== "string" ||
    (leftOn &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(leftOn) ||
        !Number.isFinite(Date.parse(leftOn)) ||
        new Date(leftOn).toISOString().slice(0, 10) !== leftOn))
  )
    throw new Invalid("Choose a valid departure date.");
  return { ...common, school: school.trim(), leftOn };
}
function sameEntry(a: Fields, b: Fields) {
  return (
    a.title === b.title &&
    a.year === b.year &&
    a.body === b.body &&
    (a.school || "") === (b.school || "") &&
    (a.leftOn || "") === (b.leftOn || "")
  );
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
      action: "publish";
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
function canReview(actor: Actor, kind: Kind) {
  return (
    actor.owner ||
    ((kind === "season" || kind === "hall") && actor.manages === kind)
  );
}
export function apply(
  input: Desk,
  actor: Actor,
  a: DeskAction,
  now = new Date().toISOString(),
): Desk {
  if (!a || typeof a !== "object") throw new Invalid("Missing request.");
  const d = structuredClone(input);
  d.version++;
  if (a.action === "submit" || a.action === "publish") {
    if (a.action === "publish" && !canReview(actor, a.kind))
      throw new Invalid("Page manager access required.");
    if (!archiveKinds.includes(a.kind)) throw new Invalid("Choose an archive.");
    const data = fields(a.fields, a.kind);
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
          r.kind === a.kind && r.target === prior?.id && sameEntry(r, data),
      )
    )
      throw new Invalid("This submission is already waiting for review.");
    if (prior && sameEntry(prior, data))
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
    if (a.action === "publish") {
      // Validate and approve in a single versioned write.
      d.version = input.version;
      return apply(
        d,
        actor,
        { action: "approve", ids: [d.requests[0].id] },
        now,
      );
    }
    return d;
  }
  if (!actor.owner && a.action !== "approve" && a.action !== "return")
    throw new Invalid("Commissioner access required.");
  if (a.action === "reopen") {
    const row = d.requests.find(
      (r) => r.id === a.id && r.status === "returned",
    );
    if (!row) throw new Changed("Entry is no longer available.");
    row.status = "pending";
    delete row.decided;
    delete row.reviewedBy;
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
    if (!canReview(actor, r.kind) || (!actor.owner && a.ids.length !== 1))
      throw new Invalid("Review only submissions for your page.");
    if (a.ids.length > 1 && (!r.source || r.user))
      throw new Invalid("Review member submissions individually.");
    r.reviewedBy = actor.name;
    r.decided = now;
    if (a.action === "return") {
      r.reason =
        typeof a.reason === "string" ? a.reason.trim().slice(0, 600) : "";
      r.status = "returned";
      continue;
    }
    const prior = d.published.find((s) => s.id === r.target);
    if (
      r.target &&
      (!prior || prior.kind !== r.kind || prior.published !== r.base)
    )
      throw new Changed(
        "This suggestion is based on an older entry. Return it for revision.",
      );
    const data = a.fields
      ? fields(a.fields, r.kind)
      : {
          title: r.title,
          year: r.year,
          body: r.body,
          ...(r.kind === "graveyard"
            ? { school: r.school, leftOn: r.leftOn }
            : {}),
        };
    const original = prior || r;
    const story: Story = {
      ...data,
      id: original.id,
      kind: r.kind,
      author: original.author,
      created: original.created,
      source: original.source,
      photos: original.photos,
      coachLabels: original.coachLabels,
      handle: original.handle,
      film: original.film,
      departure: original.departure,
      media: original.media,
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
    manages: actor.manages,
    stories: d.published,
    notices: [],
    images: {},
    queue: d.requests
      .filter(
        (r) =>
          actor.owner ||
          r.user === actor.id ||
          (r.status === "pending" && canReview(actor, r.kind)),
      )
      .map((row) => {
        const copy = { ...row };
        delete copy.user;
        return copy;
      }),
  };
}
