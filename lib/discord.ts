// Shared between the client (room page) and the /api/discord/notify route.
// No secrets here — the webhook URL itself only ever lives server-side.

export type DiscordPersonSummary = {
  name: string;
  team?: string;
};

export type DiscordExtensionSummary = DiscordPersonSummary & {
  // The date (YYYY-MM-DD) the player asked for extra time until.
  requestedUntilDate: string;
};

export type DiscordGrantedSummary = DiscordPersonSummary & {
  until?: string;
};

export type DiscordWeekSummary = {
  dynasty?: { syncedAt: string; lines: string[] };
  ready: DiscordPersonSummary[];
  vacation: DiscordPersonSummary[];
  noResponse: DiscordPersonSummary[];
  pending: DiscordExtensionSummary[];
  granted: DiscordGrantedSummary[];
  denied: DiscordPersonSummary[];
  notReady: DiscordPersonSummary[];
};

export type DiscordNotifyPayload =
  | {
      type: "ready";
      seasonId?: string;
      year?: number;
      period?: string;
      seasonTitle: string;
      week: number;
      playerName: string;
      team?: string;
    }
  | {
      type: "extension_requested";
      seasonTitle: string;
      week: number;
      playerName: string;
      team?: string;
      // The date (YYYY-MM-DD) the player asked for extra time until.
      requestedUntilDate: string;
      reason?: string;
    }
  | {
      type: "extension_granted";
      seasonTitle: string;
      week: number;
      playerName: string;
      team?: string;
      // Pre-formatted display string, e.g. "Wednesday, 8/6/2026, 7:00 PM – 10:00 PM".
      newTime: string;
    }
  | {
      type: "extension_denied";
      seasonTitle: string;
      week: number;
      playerName: string;
      team?: string;
      // The existing planned advance remains unchanged when a request is denied.
      plannedAdvanceTime: string;
    }
  | {
      type: "summary";
      seasonId: string;
      // The big header text, e.g. "Preseason 2026" or "Week 3 2026".
      periodHeading: string;
      summary: DiscordWeekSummary;
      // Pre-formatted display string, e.g. "7/11/2026, 7:00 PM – 10:00 PM".
      plannedAdvanceTime?: string | null;
      pingEveryone?: boolean;
    }
  | {
      type: "reminder";
      seasonId: string;
      // The big header text, e.g. "Preseason 2026" or "Week 3 2026".
      periodHeading: string;
      summary: DiscordWeekSummary;
      // Pre-formatted display string, e.g. "7/11/2026, 7:00 PM – 10:00 PM".
      plannedAdvanceTime?: string | null;
      pingEveryone: boolean;
    }
  | {
      // Just the header + buttons, no ready/pending/granted/denied
      // breakdown -- for a quick "check in" nudge without re-posting the
      // full status list every time.
      type: "nudge";
      seasonId: string;
      periodHeading: string;
      plannedAdvanceTime?: string | null;
      pingEveryone?: boolean;
    };
