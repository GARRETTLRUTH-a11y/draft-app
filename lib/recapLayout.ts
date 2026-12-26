import { checkEdition, sealEdition, endLine } from "./editionSeal";
import { stripIndex } from "./weekIndex";

export function gameRule(group: "PvP" | "CPU", num: number) {
  return "─────  **" + group + " " + num + "**  ─────\n";
}

// Keep the existing post boundaries, message IDs, cover links and body text.
export function reformatRecaps(original: string[]) {
  const raw = original.map((s, i) => (i ? s : stripIndex(s)));
  if (!checkEdition(raw)) throw Error("Incomplete edition");
  let group: "PvP" | "CPU" | undefined,
    num = 0;
  const parts = raw.map((s) => {
    const heading = s.match(/^## (.+)$/m)?.[1];
    if (heading) {
      group = heading.includes("PvP Recaps")
        ? "PvP"
        : heading.includes("CPU Recaps")
          ? "CPU"
          : undefined;
      num = 0;
    }
    if (!group) return s;
    const side = group;
    let text = s
      .replace(/^(?:━+|─+  \*\*(?:PvP|CPU) \d+\*\*  ─+)\n\n(?=### )/gm, "")
      .replace(/^### /gm, () => gameRule(side, ++num) + "\n### ");
    if (text.length > 2000) text = text.replace(/ +• +/g, " • ");
    if (text.length > 2000)
      text = text.replace(
        /^─+  \*\*(PvP|CPU) \d+\*\*  ─+\n\n/gm,
        "────────\n\n",
      );
    if (text.length > 2000) throw Error("Recaps require repagination");
    return text;
  });
  const last = parts.length - 1;
  parts[last] = parts[last].replace(
    /#edition-[a-f0-9]{32}>\)\n\n━+$/,
    "#edition-" + "0".repeat(32) + ">)\n\n" + endLine,
  );
  sealEdition(parts);
  parts[0] = original[0];
  return parts;
}
