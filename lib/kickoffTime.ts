// A floating proposal holds one candidate per valid zone. Its at field
// is only the expiration cutoff until the author selects a specific zone.
export type KickoffTime = {
  at: string;
  zone: string;
  choices?: Record<string, string>;
  wallLabel?: string;
};
export const zones: Record<string, string> = {
  ET: "America/New_York",
  CT: "America/Chicago",
  MT: "America/Denver",
  PT: "America/Los_Angeles",
};
const dayNames = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
const clocks = new Map<string, Intl.DateTimeFormat>();
function clock(zone: string) {
  let f = clocks.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    clocks.set(zone, f);
  }
  return (at: number) => {
    const parts = Object.fromEntries(
      f.formatToParts(at).map((p) => [p.type, Number(p.value)]),
    );
    return Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
    );
  };
}
export function localKickoff(
  date: string,
  time: string,
  zone: string,
): KickoffTime | null {
  const wall = Date.parse(date + "T" + time + ":00Z");
  if (
    !Number.isFinite(wall) ||
    new Date(wall).toISOString().slice(0, 16) !== date + "T" + time
  )
    return null;
  const local = clock(zone);
  // Get the actual offsets before and after a possible clock change.
  const offsets = new Set(
    [-1, 1].map((d) => {
      const probe = wall + d * 86400000;
      return probe - local(probe);
    }),
  );
  const possible = [...offsets]
    .map((o) => wall + o)
    .filter((t) => local(t) === wall);
  return possible.length === 1
    ? { at: new Date(possible[0]).toISOString(), zone }
    : null;
}
export function parseKickoffChat(
  input: string,
  sent: number,
): KickoffTime | null {
  if (!input || input.length > 240 || !Number.isFinite(sent)) return null;
  const s = input
    .toLowerCase()
    .replace(/<@!?\d{16,21}>/g, " ")
    .replace(/[’‘]/g, "'")
    .replace(/\b([ap])\.m\.?/g, "$1m")
    .trim();
  if (
    /[\n\r`<>/]|https?:|\b(?:no|not|never|can'?t|cannot|won'?t|don'?t|doesn'?t|couldn'?t|wouldn'?t|isn'?t|unavailable|before|after|later|earlier|until|till|between|or|instead of|next|last|yesterday|cancel\w*|work ends|busy|off work|dinner|bedtime|meeting|breakfast|lunch|midnight|noon|flight|appointment|practice|utc|gmt|british|london|hawaii|arizona|alaska|cet|bst)\b/.test(
      s,
    )
  )
    return null;
  const relative = s.match(
    /^(?:(?:can (?:we|you|u)|let'?s|i can|wanna|we can|i'?ll be ready|how about|ready|i'?m free)\s+)?(?:(?:run(?: it)?|go|kick(?: off)?|play|start|do it)\s+)?in\s+(\d{1,3})(?:\s*(minutes?|mins?|m|hours?|hrs?|h))?[?!. ]*$/,
  );
  if (relative) {
    const n = +relative[1] * (relative[2]?.startsWith("h") ? 60 : 1);
    if (n < 2 || n > 240) return null;
    return { at: new Date(sent + n * 60000).toISOString(), zone: zones.ET };
  }
  const normalized = s.replace(
    /(\d|am|pm)(?=(?:[ecmp][sd]?t|eastern|central|mountain|pacific)\b)/g,
    "$1 ",
  );
  const times = [
    ...normalized.matchAll(
      /\b(\d{1,2})(?::?(\d{2}))?(?:\s*(am|pm))?(?:[ -]?(ish))?\b/g,
    ),
  ];
  if (times.length !== 1) return null;
  const [raw, h, m = "00", meridiem, ish] = times[0];
  if (+h < 1 || +h > 12 || +m >= 60) return null;
  const rest = normalized.replace(raw, " ");
  if (
    /[\d:$%+#]|(?:^|\s)-(?:\s|$)|\b(?:ist|ast|hst|akst|akdt|british|cest|pts|points?|yards?|yds?|mins?|minutes?|hrs?|hours?|days?|wins?|lost|won|score|spread|line|odds|bet|rank|week|stars?|touchdowns?|tds?|picks?|quarter|overtime|plays|left|nah|nope|impossible|ain't|ain’t|bad|doesnt|negative|maybe later)\b/.test(
      rest,
    )
  )
    return null;
  const zoneMatches =
    rest.match(/\b(?:[ecmp][sd]?t|eastern|central|mountain|pacific)\b/g) ?? [];
  if (zoneMatches.length > 1) return null;
  const specified = zoneMatches[0]
    ? zones[zoneMatches[0][0].toUpperCase() + "T"]
    : undefined;
  const days =
    rest.match(
      /\b(?:today|tonight|tn|tnite|tmrw|tmr|tmw|tomorrow|tomo|tmro|sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?)\b/g,
    ) ?? [];
  if (days.length > 1) return null;
  // Only short time-only replies or scheduling language, never arbitrary chat.
  const context = rest
    .replace(zoneMatches[0] ?? "", " ")
    .replace(days[0] ?? "", " ")
    .replace(/\b(?:standard|daylight)?\s*time\b/g, " ")
    .replace(/[^a-z']+/g, " ")
    .trim();
  if (
    /\b(?:movie|dinner|kids?|putting|bed|bedtime|show|taking|leaving|leave|get home|home from|shift|clock|stream starts|kickoff for|work at|working|watching|tv|practice|call|training|busy|school|church|finish|ends|back by|went|played|yesterday|change from|maybe not|too late|too early|bye|final|flight)\b/.test(
      context,
    )
  )
    return null;
  if (
    context &&
    !/\b(?:can|could|available|free|play|kick|kickoff|kickin|game|start|schedule|scheduled|reschedule|do|how about|what about|good|works?|ready|down|around|at|let'?s|thinking|shoot for|aim for|sound|ok|okay|fine|cool|what time|meet|run|wanna|for|shoot|about|say|go|ish|im free|i'?m in)\b/.test(
      context,
    )
  )
    return null;
  if (
    !meridiem &&
    !ish &&
    raw === h &&
    !specified &&
    !days.length &&
    !context &&
    !s.includes("?")
  )
    return null;
  const day = days[0] ?? "today";
  if (!meridiem && /\bmorning\b/.test(s)) return null;
  const ampm = meridiem ?? "pm";
  if (["tonight", "tn", "tnite"].includes(day) && ampm === "am") return null;
  const wd = dayNames.findIndex((d) => d.startsWith(day));
  const hour = (+h % 12) + (ampm === "pm" ? 12 : 0);
  const resolve = (zone: string) => {
    const date = new Date(clock(zone)(sent));
    const ahead =
      wd >= 0
        ? (wd - date.getUTCDay() + 7) % 7
        : /^(tomorrow|tmrw|tmr|tmw|tomo|tmro)$/.test(day)
          ? 1
          : 0;
    date.setUTCDate(date.getUTCDate() + ahead);
    const kickoff = localKickoff(
      date.toISOString().slice(0, 10),
      String(hour).padStart(2, "0") + ":" + m,
      zone,
    );
    return kickoff && Date.parse(kickoff.at) > sent ? kickoff : null;
  };
  if (specified) return resolve(specified);
  const choices: Record<string, string> = {};
  for (const [key, zone] of Object.entries(zones)) {
    const time = resolve(zone);
    if (time) choices[key] = time.at;
  }
  const at = Object.values(choices).sort().pop();
  if (!at) return null;
  return {
    at,
    zone: "",
    choices,
    wallLabel: String(+h) + ":" + m + " " + ampm.toUpperCase(),
  };
}
