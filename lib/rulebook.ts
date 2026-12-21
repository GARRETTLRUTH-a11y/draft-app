import type { RulesFeed } from "./leagueRules";
type Post = RulesFeed["posts"][number];
type FileRef = Post["files"][number];
const topics: [string, RegExp][] = [
  [
    "Scheduling & advances",
    /schedul|advance|ready to|\brta\b|deadline|extension|vacation|no.?show|availability|hours?|\bhrs?\b|time zone/i,
  ],
  [
    "Streaming & results",
    /stream|twitch|youtube|broadcast|recording|screenshot|disconnect|restart|desync|replay/i,
  ],
  [
    "Coaches & schools",
    /coach|school|start(ing)? a team|select|conference|program|join|eligib|star team|team change|job offer|carousel/i,
  ],
  [
    "Recruiting & rosters",
    /recruit|transfer portal|redshirt|position change|depth chart|roster|scholarship|player edit|cutting/i,
  ],
  [
    "Gameplay",
    /play.?book|quarter|cooldown|cool.down|runoff|clock|punt|fourth|4th|field goal|kickoff|blitz|audible|offense|defense|gameplay|sliders?|onside|difficulty|simulat|formation|no huddle|chew|touchdown/i,
  ],
  ["Sportsbook", /betting|wager|sportsbook|picks|parlay|spread|bankroll/i],
  [
    "Conduct & penalties",
    /sportsmanship|conduct|warning|suspend|suspension|violation|penalt|exploit|cheat|abuse|respect|strike|removal|punish/i,
  ],
  ["League policies", /.*/],
];
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\bfourth\b/g, "4th")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
function topic(s: string) {
  return topics.find(([, re]) => re.test(s))![0];
}
export type Rule = {
  title: string;
  body: string;
  post: Post;
  file?: FileRef;
  section: string;
  number: string;
};
export function chapters(feed: RulesFeed) {
  const rows: Rule[] = [];
  function add(post: Post, text: string, file?: FileRef) {
    let title = "",
      lines: string[] = [],
      context = "";
    function flush() {
      const body = lines.join("\n").trim();
      if (!body && !title) return;
      const section = topic(title) || context;
      const match = section === "League policies" ? topic(body) : section;
      if (match !== "League policies") context = match;
      rows.push({
        title,
        body,
        section: match === "League policies" && context ? context : match,
        post,
        file,
        number: "",
      });
      lines = [];
      title = "";
    }
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) {
        if (lines.length && !file) flush();
        continue;
      }
      const clean = line.replace(/^#{1,6}\s+|^\*\*|\*\*$|^__|__$/g, "").trim();
      if (
        clean &&
        clean.length < 90 &&
        (/^#{1,6}\s|^\*\*[^*]+\*\*$|^__[^_]+__$/.test(line) ||
          (/^[^a-z]*[A-Z]{3}[^a-z]*$/.test(clean) && !/[.!?]$/.test(clean)))
      ) {
        if (lines.length) flush();
        title = title ? title + " · " + clean : clean;
      } else {
        if (lines.length && /^(?:[-*•●▪◦➤]|\(?\d{1,2}[.)])\s+/.test(line))
          flush();
        lines.push(line.replace(/^[-*•●▪◦➤]\s+/, ""));
      }
    }
    flush();
  }
  for (const post of feed.posts) {
    if (post.text) add(post, post.text);
    for (const file of post.files)
      if (file.transcript) add(post, file.transcript, file);
  }
  return topics
    .map(([name]) => ({ name, rules: rows.filter((r) => r.section === name) }))
    .filter((c) => c.rules.length)
    .map((c, i) => ({
      ...c,
      rules: c.rules.map((r, j) => ({
        ...r,
        number: i + 1 + "." + String(j + 1).padStart(2, "0"),
      })),
    }));
}
export function matches(r: Rule, q: string) {
  const hay = normalize(
    [
      r.number,
      r.section,
      r.title,
      r.body,
      r.file?.name,
      r.post.pinned ? "pinned" : "",
    ].join(" "),
  );
  return normalize(q)
    .split(" ")
    .every((word) => hay.includes(word));
}
