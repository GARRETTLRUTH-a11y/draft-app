import {
  apply,
  archiveKinds,
  Invalid,
  sections,
  type Actor,
  type Desk,
  type Kind,
} from "./historyDesk";

export const historyChannel = {
  guild: "1261783195687452712",
  id: "1586816780381192283",
};
export type Picture = {
  id: string;
  url: string;
  size: number;
  content_type: string;
};
type Input = { custom_id?: string; value?: string; values?: string[] };
export type SubmissionData = {
  custom_id?: string;
  components?: { component?: Input; components?: Input[] }[];
  resolved?: { attachments?: Record<string, Picture> };
};

export function historyKind(id: string) {
  return archiveKinds.find((kind) => id === "history:" + kind);
}

export function historyForm(kind: Kind) {
  function input(
    custom_id: string,
    label: string,
    max_length: number,
    style = 1,
    required = true,
  ) {
    return {
      type: 18,
      label,
      component: { type: 4, custom_id, style, required, max_length },
    };
  }
  return {
    type: 9,
    data: {
      title: sections[kind],
      custom_id: "history:" + kind,
      components: [
        input(
          "title",
          kind === "hall"
            ? "Nominee or achievement"
            : kind === "graveyard"
              ? "Coach name"
              : "Title",
          150,
        ),
        input("year", "Season or year", 50, 1, false),
        ...(kind === "graveyard"
          ? [input("school", "Schools coached", 500, 1, false)]
          : []),
        input(
          "body",
          kind === "hall"
            ? "Why should this be in the Hall?"
            : "What should the league remember?",
          4000,
          2,
        ),
        {
          type: 18,
          label: "Screenshots or graphics",
          description: "Optional. Up to 4 JPG, PNG or WebP images, 10 MB each.",
          component: {
            type: 19,
            custom_id: "photos",
            required: false,
            min_values: 0,
            max_values: 4,
          },
        },
      ],
    },
  };
}

export function parseHistoryForm(data: SubmissionData) {
  const fields = (data.components || []).flatMap((row) =>
    row.component ? [row.component] : row.components || [],
  );
  const field = (key: string) => fields.find((f) => f.custom_id === key);
  const ids = field("photos")?.values ?? [];
  if (
    !Array.isArray(ids) ||
    ids.length > 4 ||
    new Set(ids).size !== ids.length ||
    Object.keys(data.resolved?.attachments ?? {}).length !== ids.length
  )
    throw new Invalid("Choose up to four different images.");
  const images = ids.map((id) => {
    const file = data.resolved?.attachments?.[id];
    if (
      !/^\d{16,21}$/.test(id) ||
      !file ||
      file.id !== id ||
      !/^image\/(png|jpeg|webp)$/.test(file.content_type) ||
      !Number.isInteger(file.size) ||
      file.size <= 0 ||
      file.size > 10_000_000 ||
      !/^https:\/\/cdn\.discordapp\.com\/(ephemeral-)?attachments\/\d{16,21}\/\d{16,21}\//.test(
        file.url,
      ) ||
      file.url.split("/")[5] !== id
    )
      throw new Invalid("Use JPG, PNG or WebP images up to 10 MB each.");
    return file;
  });
  const value = (key: string) => field(key)?.value ?? "";
  return {
    images,
    fields: {
      title: value("title"),
      year: value("year"),
      body: value("body"),
      school: value("school"),
    },
  };
}

export function queueHistory(
  desk: Desk,
  actor: Actor,
  event: string,
  kind: Kind,
  form: ReturnType<typeof parseHistoryForm>,
) {
  if (!/^\d{16,21}$/.test(event))
    throw new Invalid("Please open a new submission form.");
  const id = "history-" + event;
  if (desk.requests.some((r) => r.id === id)) return null;
  const next = apply(
    desk,
    { ...actor, owner: false },
    { action: "submit", kind, fields: form.fields },
  );
  const request = next.requests[0];
  request.id = id;
  if (form.images.length) request.photos = form.images.map((file) => file.id);
  return next;
}
