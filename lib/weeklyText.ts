import type { RecapCard } from "./sportsCenterCard";

// Keep each headline and its body together. Continuations use ordinary
// Discord text, with no embeds, mention parsing or interactive components.
function pages(title: string, sections: string[]) {
  const out: string[] = [];
  const continuation = "## " + title.replace(/^#+ /, "") + " · continued";
  if (continuation.length > 500) throw Error("Invalid weekly title");
  let page = title;
  function flush() {
    out.push(page);
    page = continuation;
  }
  for (const section of sections) {
    if (!section.trim()) continue;
    let rest = section;
    const heading = section.match(/^### [^\n]{1,240}\n/)?.[0] ?? "";
    if (page.length + 2 + rest.length > 2000 && page !== title) flush();
    while (page.length + 2 + rest.length > 2000) {
      const room = 2000 - page.length - 2;
      let cut = rest.lastIndexOf("\n", room);
      if (cut < Math.max(heading.length, 1)) cut = rest.lastIndexOf(" ", room);
      if (cut < Math.max(heading.length, 1)) {
        cut = room;
        const tag = rest.lastIndexOf("<@&", cut - 1);
        if (tag > 0 && rest.indexOf(">", tag) >= cut) cut = tag;
        if (/[\uD800-\uDBFF]/.test(rest[cut - 1])) cut--;
      }
      page += "\n\n" + rest.slice(0, cut);
      rest = rest.slice(cut).trimStart();
      flush();
      if (heading) page += "\n\n" + heading.trimEnd() + " · continued";
    }
    if (rest) page += "\n\n" + rest;
  }
  if (page !== title && page !== continuation) out.push(page);
  return out;
}

export function weeklyText(
  label: string,
  year: number,
  edition: string,
  recap: RecapCard | null,
  mention: (text: string) => string = (text) => text,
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
    out.push(
      ...pages("# " + label + " preview · " + year, sections.map(mention)),
    );
  }
  if (recap) {
    out.push(
      ...pages(
        "# " + recap.title,
        [
          recap.description + "\n" + recap.footer.text,
          ...recap.fields.map(
            (f) =>
              "### " +
              f.name.replace(/ +/g, " ") +
              "\n" +
              f.value.replace(/\]\((https:\/\/[^)]+)\)/g, "](<$1>)"),
          ),
          "[Full recap](<" + recap.url + ">)",
        ].map(mention),
      ),
    );
  }
  return out;
}
