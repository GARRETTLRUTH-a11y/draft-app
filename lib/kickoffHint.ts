import { parseKickoffChat } from "./kickoffTime";

export const hintCooldown = 6 * 60 * 60 * 1000;
export const hintDelay = 45_000;

// Match availability and scheduling, not every mention of a day in game chat.
// A recognized time (including a pending zone choice) belongs to the card.
export function vagueKickoff(input: string, sent: number) {
  if (!input || input.length > 240 || parseKickoffChat(input, sent))
    return false;
  const s = input
    .toLowerCase()
    .replace(/<@!?\d{16,21}>/g, " ")
    .replace(/[’']/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (
    /[<>\x60/]|\b(?:score|final|stream\w*|watch\w*|tv|movie|recap|highlights?|rankings?|advance|rta|broadcast|practice|dinner|won|lost|win|stats|recruit\w*|bet(?:s|ting)?|weather|playbook|play call|defense|offense|uniforms?|already played|cant|cannot|unavailable|not free|not available|wont|no longer)\b/.test(
      s,
    )
  )
    return false;
  const period =
    /\b(?:tonight|tn|tnite|today|tomorrow|tmr|tmrw|tmw|tomo|later|morning|afternoon|evening|night|weekend|weekdays?|after work|after school|lunch|sometime|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/;
  const question =
    /\b(?:when|what time|how soon|what day|what works|what about|how about|hows|whats|what does|what is)\b/;
  const availability =
    /\b(?:available|availability|free|schedule|work for|works for|good for|good time|can (?:we|i|you|u)|play|kick(?:off)?|run it|ready|around|open|down to|doable|look(?:ing|s)? like|looking|any ?time|sometime)\b/;
  if (/\d/.test(s)) {
    // Do not prompt for a past exact time, a score or a date by itself.
    return (
      /\b(?:between \d{1,2}(?::\d\d)? ?(?:am|pm)? ?and \d{1,2}|\d{1,2}(?::\d\d)? ?(?:am|pm)? ?(?:to|or|[-–]) ?\d{1,2})\b/.test(
        s,
      ) &&
      (period.test(s) ||
        availability.test(s) ||
        /\b(?:am|pm|et|ct|mt|pt|est|cst|mst|pst)\b/.test(s))
    );
  }
  if (
    /^(?:hey |yo )?(?:what time(?: works| is good| can we go)?|when|what works|whens good|when works|when can (?:we|u|you) (?:go|run|do it)|(?:are )?(?:you|u) (?:free|available))[?!. ]*$/.test(
      s,
    )
  )
    return true;
  if (question.test(s) && availability.test(s)) return true;
  if (!period.test(s)) return false;
  if (
    /\b(?:how does|hows|what time|how is|look for|lookin|is good|would .+ work|does .+ work|works for me|good with me)\b/.test(
      s,
    )
  )
    return true;
  return (
    availability.test(s) ||
    /^(?:(?:hey|yo|maybe|probably|how about|what about|is|can we do) )?(?:late |early |this |later )?(?:tonight|tn|tnite|today|tomorrow|tmr|tmrw|tmw|tomo|later|after work|this weekend|morning|afternoon|evening)(?: (?:morning|afternoon|evening|night|good|work|works|for you|for u|ok|okay))?[?!. ]*$/.test(
      s,
    )
  );
}

export function kickoffHint(messageId: string) {
  return {
    content: [
      "🏈 **What Time Works for Kickoff?**",
      "Send one specific time here, like **tonight at 8:30 PM ET**, **tomorrow at 9 PM CT** or **in 30 minutes**. You can also use **/schedule**.",
      "I’ll post a kickoff card with your side confirmed. Your opponent can react 👍 to your message or the card, reply **sounds good**, or tap **Confirm kickoff**.",
    ].join("\n"),
    allowed_mentions: { parse: [] },
    flags: 4096,
    nonce: "kht-" + messageId,
    enforce_nonce: true,
  };
}
