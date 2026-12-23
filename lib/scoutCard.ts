export const letters = [
  "F",
  "D-",
  "D",
  "D+",
  "C-",
  "C",
  "C+",
  "B-",
  "B",
  "B+",
  "A-",
  "A",
  "A+",
];
export const attributes = {
  SPD: "Speed",
  ACC: "Acceleration",
  STR: "Strength",
  AGI: "Agility",
  COD: "Change of direction",
  JMP: "Jumping",
  THP: "Throw power",
  SAC: "Short accuracy",
  MAC: "Medium accuracy",
  DAC: "Deep accuracy",
  BTK: "Break tackle",
  CTH: "Catching",
  CAR: "Carrying",
  MCV: "Man coverage",
  ZCV: "Zone coverage",
  PRS: "Press",
  AWR: "Awareness",
  TAK: "Tackle",
  BSH: "Block shedding",
  FMV: "Finesse moves",
  PMV: "Power moves",
  PBK: "Pass block",
  RBK: "Run block",
  CIT: "Catch in traffic",
  SPC: "Spectacular catch",
  HPW: "Hit power",
  TUP: "Throw under pressure",
  KPW: "Kick power",
  KAC: "Kick accuracy",
};
export type Ratings = Record<string, number>;
export type Card = {
  pt: string;
  tag: string;
  abilities: string;
  ratings: Ratings;
  offer: string;
  hours: number | null;
  ask: number | null;
  bid: number | null;
  interests: string[];
  grades: string[];
  red: number;
};
export const emptyCard = (): Card => ({
  pt: "",
  tag: "",
  abilities: "",
  ratings: {},
  offer: "",
  hours: null,
  ask: null,
  bid: null,
  interests: ["", "", ""],
  grades: ["", "", ""],
  red: 0,
});
export function validCard(c: Card) {
  const num = (x: number, max: number) =>
    Number.isSafeInteger(x) && x >= 0 && x <= max;
  const three = (a: string[], check: (x: string) => boolean) =>
    Array.isArray(a) &&
    a.length === 3 &&
    a.every((v) => typeof v === "string" && check(v));
  const grade = (g: string) => g === "" || letters.includes(g);
  return (
    !!c &&
    Object.keys(c).every((k) => Object.hasOwn(emptyCard(), k)) &&
    grade(c.pt) &&
    ["", "Gem", "Bust", "Normal"].includes(c.tag) &&
    ["", "First offer available", "Already offered"].includes(c.offer) &&
    typeof c.abilities === "string" &&
    c.abilities.length <= 240 &&
    c.ratings &&
    typeof c.ratings === "object" &&
    !Array.isArray(c.ratings) &&
    Object.entries(c.ratings).every(
      ([k, v]) => Object.hasOwn(attributes, k) && num(v, 99),
    ) &&
    (c.hours === null || num(c.hours, 100)) &&
    (c.ask === null || (num(c.ask, 1000000) && c.ask > 0)) &&
    (c.bid === null || num(c.bid, 1000000)) &&
    three(c.grades, grade) &&
    three(c.interests, (v) => v.length <= 56) &&
    num(c.red, 3)
  );
}
export function parseCard(text: string) {
  const ratings: Ratings = {};
  for (const [key, label] of Object.entries(attributes)) {
    const word = "\\b(?:" + key + "|" + label.replaceAll(" ", "\\s+") + ")\\b";
    const n =
      text.match(new RegExp(word + "[ \\t:=|–-]{0,6}(\\d{2})\\b", "i"))?.[1] ??
      text.match(new RegExp("\\b(\\d{2})[ \\t:|]{1,5}" + word, "i"))?.[1];
    if (n) ratings[key] = +n;
  }
  const pt = text
    .match(/\b(?:playing\s*time|PT)\s*[:|]?\s*([ABCDF][+-]?)(?!\w)/i)?.[1]
    ?.toUpperCase();
  const tag = text.match(/\b(gem|bust)\b/i)?.[1].toLowerCase();
  const abilities = text
    .match(
      /\b(?:abilities|ability|physicals?|mentals?)\b[ :|\t]*\n?([^\n]{2,160})/gi,
    )
    ?.map((x) => x.replace(/^\w+[ :|\t\n]*/, ""))
    .join(", ")
    .slice(0, 240);
  return {
    ratings,
    ...(pt && letters.includes(pt) ? { pt } : {}),
    ...(tag ? { tag: tag === "gem" ? "Gem" : "Bust" } : {}),
    ...(abilities ? { abilities } : {}),
  };
}
