import type { Story } from "./historyDesk";

// Original posts span two editions with overlapping in-game years.
const archived: Record<string, number> = {
  "1455951390491803700": 2604,
  "1455989531038978305": 2604,
  "1472758866436686087": 2605,
  "1472758879237705790": 2605,
  "1491840553053192192": 2606,
  "1509985776094674955": 2607,
  "1527018227434000529": 2608,
  "1546914791438684220": 2701,
  "1560710837386354821": 2702,
};
// Hall of Fame results for CFB 26 and the recorded CFB 27 final.
const finals: Record<number, string> = {
  2601: "Texas A&M (CPU) 41, Clemson (CPU) 14",
  2602: "TeddysDad 48, KarlHungus 0",
  2603: "TeddysDad 42, KarlHungus 28",
  2703: "Baylor (Dee) 59, Boston College (Teddy) 22",
};
function keyFor(s: Story) {
  const key = archived[s.id.replace(/^discord-/, "")];
  if (key) return key;
  const label = s.title + " " + s.year;
  const edition = Number(label.match(/\bCFB\s*(26|27)\b/i)?.[1] || 27);
  const n = Number(label.match(/\bseason\s*#?(\d{1,2})\b/i)?.[1]);
  const year = Number(s.year.match(/\b20\d\d\b/)?.[0]);
  const number = n || year - (1998 + edition);
  if (number >= 1 && number <= (edition === 26 ? 8 : 99))
    return edition * 100 + number;
}
export function seasonArchive(stories: Story[], year: number) {
  const current = Math.max(2029, year || 2029);
  const groups = new Map<number, Story[]>();
  for (let k = 2601; k <= 2608; k++) groups.set(k, []);
  for (let k = 2701; k <= 2700 + Math.min(99, current - 2025); k++)
    groups.set(k, []);
  const other: Story[] = [];
  for (const s of stories) {
    const k = keyFor(s);
    if (!k) {
      other.push(s);
      continue;
    }
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(s);
  }
  return [
    ...Array.from(groups.keys())
      .sort((a, b) => a - b)
      .map((k) => {
        const edition = Math.floor(k / 100),
          n = k % 100;
        const year = 1998 + edition + n;
        return {
          title: "CFB " + edition + " - Season " + n,
          year: String(year),
          items: groups.get(k)!,
          final: finals[k] || "",
          active: edition === 27 && year === current,
        };
      }),
    ...other.map((s) => ({
      title: s.title,
      year: s.year,
      items: [s],
      final: "",
      active: false,
    })),
  ];
}
