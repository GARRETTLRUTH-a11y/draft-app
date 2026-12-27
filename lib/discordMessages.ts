// Builds the exact JSON body sent to the Discord webhook. Shared by the
// host-triggered /api/discord/notify route and the background
// /api/cron/season-reminders route, so both produce identical formatting.

import { advanceReminder } from "./advancePolicy";
import { leagueOrigin } from "@/lib/leagueShare";
import { formatWeekLabel, REMINDER_TIMEZONE } from "@/lib/season";
import type {
  DiscordExtensionSummary,
  DiscordGrantedSummary,
  DiscordNotifyPayload,
  DiscordPersonSummary,
  DiscordWeekSummary,
} from "@/lib/discord";

const COLOR_READY = parseInt("4ade80", 16);
const COLOR_GOLD = parseInt("f5d273", 16);
const COLOR_URGENT = parseInt("ED4245", 16);

function personLine(person: DiscordPersonSummary) {
  return `**${person.team || person.name}** (${person.name})`;
}

// Parses a YYYY-MM-DD date (no time component) as a local calendar date,
// so it doesn't shift a day when displayed in a different timezone. Guards
// against pre-migration requests that predate the requestedUntilDate field.
function formatRequestedDate(isoDate: string | undefined) {
  if (!isoDate) return "an unspecified date";
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return new Date(year, month - 1, day).toLocaleDateString();
}

function fieldValue(lines: string[]) {
  const value = lines.join("\n");
  return value.length > 0 ? value.slice(0, 1024) : "—";
}

// Discord renders an empty-name/empty-value field as blank space, giving
// visible breathing room between status groups.
const SPACER_FIELD = { name: "​", value: "​" };

type DiscordEmbed = {
  title?: string;
  description?: string;
  color: number;
  fields?: { name: string; value: string }[];
  footer?: { text: string };
  timestamp?: string;
};

type DiscordButtonComponent =
  | {
      type: 2; // BUTTON
      style: 1 | 2 | 3 | 4;
      label: string;
      custom_id: string;
    }
  | {
      type: 2;
      style: 5; // LINK -- opens a URL directly, no interaction/custom_id
      label: string;
      url: string;
    };

type DiscordActionRow = {
  type: 1; // ACTION_ROW
  components: DiscordButtonComponent[];
};

export type DiscordMessage = {
  flags?: number;
  nonce?: string;
  enforce_nonce?: boolean;
  content?: string;
  embeds: DiscordEmbed[];
  // Explicit allow-list: nothing pings unless we intend it to (e.g. a
  // reminder with pingEveryone), regardless of what text ends up in
  // `content` (host-editable fields like the period label).
  allowed_mentions: { users?: string[]; parse: ("everyone" | "roles" | "users")[] };
  components?: DiscordActionRow[];
};

// Only messages sent through the bot (not the plain webhook) can have
// working buttons -- Discord routes the click back to whichever
// Application owns the message, and a plain incoming webhook doesn't own
// one. Callers that still use the webhook (ready/extension_requested) just
// won't attach this.
function actionButtonsRow(seasonId: string): DiscordActionRow {
  return {
    type: 1,
    components: [
      {
        type: 2,
        style: 3, // SUCCESS (green)
        label: "✅ I'm Ready",
        custom_id: `ready:${seasonId}`,
      },
      {
        type: 2,
        style: 2, // SECONDARY (gray) -- Discord's 5 button styles don't
        // include yellow, so this is as close as it gets to "distinct
        // from the others."
        label: "🕒 Request Extension",
        custom_id: `extend:${seasonId}`,
      },
      {
        type: 2,
        style: 1, // PRIMARY (blurple)
        label: "🔗 Link Discord Account",
        custom_id: "link_account",
      },
      {
        type: 2,
        style: 5, // LINK -- opens the room page directly, no round trip
        // through the bot.
        label: "🌐 Open Season Page",
        url: `${leagueOrigin}/season/room/${seasonId}`,
      },
      {
        type: 2,
        style: 1, // PRIMARY (blurple)
        label: "🏈 Create PvP Thread",
        custom_id: "create_pvp_thread",
      },
    ],
  };
}

function statusFields(summary: DiscordWeekSummary) {
  const { ready, vacation, noResponse, pending, granted, denied, notReady } = summary;

  const pendingLines = (list: DiscordExtensionSummary[]) =>
    list.map(
      (person) => `${personLine(person)} — until ${formatRequestedDate(person.requestedUntilDate)}`
    );

  // This route always runs server-side (Vercel's UTC runtime), while the
  // grant popup that produced `until` runs in the commissioner's browser --
  // without pinning a timezone here, the same instant renders as a
  // different wall-clock time than what was actually picked in the popup.
  const grantedLines = (list: DiscordGrantedSummary[]) =>
    list.map(
      (person) =>
        `${personLine(person)}${
          person.until
            ? ` — until ${new Date(person.until).toLocaleString(undefined, {
                timeZone: REMINDER_TIMEZONE,
                dateStyle: "short",
                timeStyle: "short",
              })}`
            : ""
        }`
    );

  // Skip empty categories entirely (e.g. no one's requested an extension
  // yet) instead of showing a blank "—" field for it, so the message
  // doesn't get cluttered with sections nobody's in.
  const games = summary.dynasty;
  const sections = [
    games?.lines?.length && Number.isFinite(Date.parse(games.syncedAt)) && {
      name: "Head-to-head · Dynasty snapshot",
      value: fieldValue([...games.lines, "Updated <t:" + Math.floor(Date.parse(games.syncedAt)/1000) + ":R>"]),
    },
    ready.length > 0 && { name: `✅ Ready (${ready.length})`, value: fieldValue(ready.map(personLine)) },
    vacation.length > 0 && {
      name: `🏖️ Vacation (${vacation.length})`,
      value: fieldValue(vacation.map(personLine)),
    },
    noResponse.length > 0 && {
      name: `🔴 No Response >24H (${noResponse.length})`,
      value: fieldValue(noResponse.map(personLine)),
    },
    pending.length > 0 && {
      name: `🕒 Pending Extension (${pending.length})`,
      value: fieldValue(pendingLines(pending)),
    },
    granted.length > 0 && {
      name: `🔵 Granted Extension (${granted.length})`,
      value: fieldValue(grantedLines(granted)),
    },
    denied.length > 0 && { name: `❌ Denied Extension (${denied.length})`, value: fieldValue(denied.map(personLine)) },
    notReady.length > 0 && { name: `⚪ Not Ready (${notReady.length})`, value: fieldValue(notReady.map(personLine)) },
  ].filter((section): section is { name: string; value: string } => Boolean(section));

  return sections.flatMap((section, index) => (index === 0 ? [section] : [SPACER_FIELD, section]));
}

export function buildDiscordMessage(payload: DiscordNotifyPayload): DiscordMessage | null {
  if (payload.type === "ready") {
    if (!payload.playerName || !payload.seasonTitle) return null;

    return {
      flags: 1 << 12, // Discord SUPPRESS_NOTIFICATIONS
      embeds: [
        {
          title: "✅ Ready to Advance",
          description: `${personLine({ name: payload.playerName, team: payload.team })} is ready to advance for ${payload.period?.trim() || formatWeekLabel(payload.week)}.`,
          color: COLOR_READY,
          footer: { text: payload.seasonTitle },
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: [] },
    };
  }

  if (payload.type === "extension_requested") {
    if (!payload.playerName || !payload.seasonTitle || !payload.requestedUntilDate) {
      return null;
    }

    const reasonLine = payload.reason ? `\n> "${payload.reason}"` : "";

    return {
      // Same big/bold + red + @everyone treatment as the granted alert --
      // the requested-until date gets its own "## " header line instead
      // of being buried in the embed, same as New Advance Time does below.
      content: `@everyone\n# ⏸️ Extension Requested\n## 🕒 Requested Until: ${formatRequestedDate(payload.requestedUntilDate)}\n${advanceReminder}`,
      embeds: [
        {
          description: `${personLine({ name: payload.playerName, team: payload.team })} requested an extension for ${formatWeekLabel(payload.week)}.${reasonLine}`,
          color: COLOR_URGENT,
          footer: { text: payload.seasonTitle },
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: ["everyone"] },
    };
  }

  if (payload.type === "extension_granted") {
    if (!payload.playerName || !payload.seasonTitle || !payload.newTime) return null;

    return {
      // Same big/bold + red + @everyone treatment as the request alert,
      // and the new time gets the same "## " header size/placement as
      // Planned Advance elsewhere instead of being buried in the embed.
      content: `@everyone\n# ✅ Extension Granted\n## 🕒 New Advance Time: ${payload.newTime}\n${advanceReminder}`,
      embeds: [
        {
          description: `${personLine({ name: payload.playerName, team: payload.team })}'s extension for ${formatWeekLabel(payload.week)} was granted.`,
          color: COLOR_URGENT,
          footer: { text: payload.seasonTitle },
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: ["everyone"] },
    };
  }

  if (payload.type === "extension_denied") {
    if (
      !payload.playerName ||
      !payload.seasonTitle ||
      !payload.plannedAdvanceTime
    ) {
      return null;
    }

    return {
      content: `@everyone\n# ❌ Extension Denied\n## 🗓️ Advance Remains: ${payload.plannedAdvanceTime}\n${advanceReminder}`,
      embeds: [
        {
          description: `${personLine({ name: payload.playerName, team: payload.team })}'s extension request for ${formatWeekLabel(payload.week)} was denied. The planned advance time is unchanged.`,
          color: COLOR_URGENT,
          footer: { text: payload.seasonTitle },
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: ["everyone"] },
    };
  }

  if (payload.type === "summary") {
    if (!payload.periodHeading || !payload.summary || !payload.seasonId) return null;

    const plannedAdvance = payload.plannedAdvanceTime || "Not set";
    // "# " and "## " are Discord's native header markdown — the only way to
    // get bigger text, since embeds don't support custom font sizes.
    // Planned Advance Time lives here (not as an embed field) so it's
    // actually readable at a glance instead of small embed text.
    const summaryHeader = `# ${payload.periodHeading}\n## 🗓️ Planned Advance: ${plannedAdvance}\n${advanceReminder}`;

    return {
      content: payload.pingEveryone ? `@everyone\n${summaryHeader}` : summaryHeader,
      embeds: [
        {
          color: COLOR_GOLD,
          fields: statusFields(payload.summary),
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: payload.pingEveryone ? ["everyone"] : [] },
      components: [actionButtonsRow(payload.seasonId)],
    };
  }

  if (payload.type === "reminder") {
    if (!payload.periodHeading || !payload.summary || !payload.seasonId) return null;

    const plannedAdvance = payload.plannedAdvanceTime || "Not set";
    const header = `# ⏰ ${payload.periodHeading}\n## 🗓️ Planned Advance: ${plannedAdvance}\n${advanceReminder}`;

    return {
      content: payload.pingEveryone ? `@everyone\n${header}` : header,
      embeds: [
        {
          title: "Reminder: mark yourself ready to advance",
          color: COLOR_GOLD,
          fields: statusFields(payload.summary),
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: payload.pingEveryone ? ["everyone"] : [] },
      components: [actionButtonsRow(payload.seasonId)],
    };
  }

  if (payload.type === "nudge") {
    if (!payload.periodHeading || !payload.seasonId) return null;

    const plannedAdvance = payload.plannedAdvanceTime || "Not set";
    const nudgeHeader = `# ${payload.periodHeading}\n## 🗓️ Planned advance: ${plannedAdvance}\n${advanceReminder}`;

    return {
      content: payload.pingEveryone ? `@everyone\n${nudgeHeader}` : nudgeHeader,
      embeds: [],
      allowed_mentions: { parse: payload.pingEveryone ? ["everyone"] : [] },
      components: [actionButtonsRow(payload.seasonId)],
    };
  }

  return null;
}
