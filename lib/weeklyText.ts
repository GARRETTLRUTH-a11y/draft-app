import type { RecapCard } from "./sportsCenterCard";

// Keep each headline and its body together. Continuations use ordinary
// Discord text, with no embeds, mention parsing or interactive components.
function pages(title: string, sections: string[]) {
  const out: string[] = [];
  let page = title;
  for (const section of sections) {
    if (!section.trim()) continue;
    if (page.length + section.length + 2 > 1950) {
      out.push(page);
      page = "## " + title.replace(/^#+ /, "") + " · continued";
    }
    if (page.length + section.length + 2 > 2000)
      throw Error("Weekly section is too long");
    page += "\n\n" + section;
  }
  if (page !== title) out.push(page);
  return out;
}

export function weeklyText(
  label: string,
  year: number,
  edition: string,
  recap: RecapCard | null,
) {
  const out: string[] = [];
  if (edition) {
    const sections = edition
      .split(/\n(?=\*\*|\[Genesis SportsCenter\])/)
      .map((section) =>
        section
          .replace(/^\*\*([^\n]+?)\*\*(?: · |\n)/, "### $1\n")
          .replace(
            /^\[Genesis SportsCenter\]/,
            "### League links\n[Genesis SportsCenter]",
          ),
      );
    out.push(...pages("# " + label + " preview · " + year, sections));
  }
  if (recap) {
    out.push(
      ...pages("# " + recap.title, [
        recap.description + "\n" + recap.footer.text,
        ...recap.fields.map(
          (f) =>
            "### " +
            f.name.replace(/ +/g, " ") +
            "\n" +
            f.value.replace(/\]\((https:\/\/[^)]+)\)/g, "](<$1>)"),
        ),
        "[Full recap](<" + recap.url + ">)",
      ]),
    );
  }
  return out;
}
