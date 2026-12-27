import type { Story } from "./historyDesk";

const teddy = "@TeddysDad - Boston College";
const purp = "@Governor Purp - Tennessee #1";
const brandon = "@Brandon - Maryland";
const dee = "@Dee - LSU";
const tvd = "@Tvd18 - Arkansas";
const buck = "@Buckland Sweetwater - Missouri";
const karl = "@KarlHungus";

export const hallNames = [teddy, purp, brandon, dee, tvd, buck, karl];
const champions = [teddy, purp, tvd, buck, brandon];
// Discord display names at the time of the two posts. Keep historical
// schools in the text separate from the coach's Discord display name.
const results = [
  purp,
  brandon,
  purp,
  dee,
  tvd,
  dee,
  teddy,
  purp,
  teddy,
  purp,
  teddy,
  karl,
  teddy,
  karl, // NCAA 26, 2032–26. 2025 was CPU vs CPU.
  brandon,
  teddy,
  buck,
  karl, // NCAA 27, 2027–26.
];
export const hallQuote =
  "🏆 “Legends were made, controllers were slammed, and championships were won. Welcome to the Hall of Champions.” 🏆";

// Only repair the two original snapshots, never a new submission or an edit.
export function restoreChampions(row: Story) {
  if (row.kind !== "hall" || !row.source || !row.id.startsWith("discord-"))
    return;
  const intro =
    row.body.includes("Legends were made") &&
    row.body.includes("Former Champions");
  const scores =
    row.body.includes("Championship History") &&
    row.body.includes("NCAA 26") &&
    row.body.includes("NCAA 27");
  if (!intro && !scores) return;
  const names = intro ? champions : results;
  if ((row.body.match(/@coach\b/g) || []).length !== names.length) return;
  let index = 0;
  row.title = intro ? hallQuote : "Championship History";
  row.body = row.body
    .slice(row.body.indexOf(intro ? "Former Champions" : "NCAA 26"))
    .replace(/^Former Champions:?\**/, "Former Champions:")
    .replace(/@coach\b/g, () => names[index++]);
}
