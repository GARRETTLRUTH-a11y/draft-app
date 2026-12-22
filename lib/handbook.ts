export type Article = {
  label: string;
  title: string;
  section: string;
  body: string;
};
export type Edition = {
  revision: number;
  published: string;
  articles: Article[];
};
export type BookView = Edition & { owner: boolean; offline?: boolean };
export const limits = { label: 55, title: 110, section: 55, body: 12000 };
export const maxRules = 120;
export function cleanArticles(input: unknown): Article[] | null {
  if (!Array.isArray(input) || !input.length || input.length > maxRules)
    return null;
  const result: Article[] = [];
  for (const row of input) {
    const read = (k: keyof Article) => {
      const value = row?.[k];
      if (
        typeof value !== "string" ||
        value.length > limits[k] ||
        (k !== "body" && /[\r\n]/.test(value))
      )
        return "";
      return value.trim();
    };
    const entry = {
      label: read("label"),
      title: read("title"),
      section: read("section"),
      body: read("body"),
    };
    if (Object.values(entry).some((s) => !s)) return null;
    result.push(entry);
  }
  return new TextEncoder().encode(JSON.stringify(result)).length <= 180000
    ? result
    : null;
}
export function edition(value: unknown): Edition | null {
  const e = value as Edition;
  if (
    !Number.isSafeInteger(e?.revision) ||
    e.revision < 1 ||
    e.revision > 99999999 ||
    typeof e.published !== "string" ||
    !Number.isFinite(Date.parse(e.published))
  )
    return null;
  const articles = cleanArticles(e.articles);
  return articles
    ? { revision: e.revision, published: e.published, articles }
    : null;
}
