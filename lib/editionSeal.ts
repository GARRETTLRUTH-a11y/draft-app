import { createHash } from "node:crypto";

// A fragment on the recap link identifies the exact ordered batch without
// visible continuation headings. Refuse cleanup if any part is missing or extra.
export const endLine = "━━━━━━━━━━━━━━━━━━━━";
const placeholder = "0".repeat(32);
export const editionFooter = (url: string) =>
  "[Full recap](<" + url + "#edition-" + placeholder + ">)\n\n" + endLine;
function digest(parts: string[]) {
  return createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex")
    .slice(0, 32);
}
export function sealEdition(parts: string[]) {
  const last = parts.length - 1;
  parts[last] = parts[last].replace(
    "#edition-" + placeholder,
    "#edition-" + digest(parts),
  );
  return parts;
}
export function checkEdition(parts: string[]) {
  const last = parts.at(-1);
  const match = last?.match(/#edition-([a-f0-9]{32})>\)\n\n━+$/);
  return (
    !!last &&
    !!match &&
    digest([
      ...parts.slice(0, -1),
      last.replace(match[0], match[0].replace(match[1], placeholder)),
    ]) === match[1]
  );
}
