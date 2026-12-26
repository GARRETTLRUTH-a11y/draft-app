import { editionFooter, sealEdition } from "./editionSeal";
import type { RecapCard } from "./sportsCenterCard";

// Discord message boundaries are not editorial section breaks.
function pages(title: string, sections: string[]) {
  if (title.length > 500) throw Error("Invalid weekly title");
  const out: string[] = [];
  let page = title;
  for (const section of sections) {
    let rest = section.trim();
    if (!rest) continue;
    if (page && page !== title && page.length + 2 + rest.length > 2000) {
      out.push(page);
      page = "";
    }
    while (rest) {
      const gap = page ? "\n\n" : "";
      const room = 2000 - page.length - gap.length;
      if (rest.length <= room) {
        page += gap + rest;
        break;
      }
      let cut = rest.lastIndexOf("\n", room);
      if (cut < room / 2) {
        const sentence = rest.lastIndexOf(". ", room - 1);
        cut =
          sentence >= room * 0.75 ? sentence + 1 : rest.lastIndexOf(" ", room);
      }
      if (cut < 1) {
        cut = room;
        const tag = rest.lastIndexOf("<@&", cut - 1);
        if (tag > 0 && rest.indexOf(">", tag) >= cut) cut = tag;
        if (/[\uD800-\uDBFF]/.test(rest[cut - 1])) cut--;
      }
      out.push(page + gap + rest.slice(0, cut).trimEnd());
      page = "";
      rest = rest.slice(cut).trimStart();
    }
  }
  if (page && page !== title) out.push(page);
  return out;
}

export function weeklyText(
  label: string,
  year: number,
  edition: string,
  recap: RecapCard | null,
  mention: (text: string, recap?: boolean) => string = (text) => text,
) {
  const out: string[] = [];
  const format = (isRecap: boolean) => (section: string) =>
    section
      .split("\n")
      .map((line) => {
        if (/^(?:#{1,3} |#\d+ )/.test(line)) return mention(line, isRecap);
        if (/^(?:⭐|(?:Offense|Defense|(?:PvP|vs CPU) [OD]) · )/.test(line))
          return line.replace(/\([^()\n]+\)/g, (school) =>
            mention(school, isRecap),
          );
        return line;
      })
      .join("\n");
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
      ...pages(
        "# " + label + " preview · " + year,
        sections.map(format(false)),
      ),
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
          editionFooter(recap.url),
        ].map(format(true)),
      ),
    );
  }
  return recap ? sealEdition(out) : out;
}
