import { cpuAt } from "./autopilot";
import {
  formatAdvanceWindow,
  formatReminderDate,
  readyPlayerIdsForWeek,
  REMINDER_TIMEZONE,
  type SeasonData,
  type AdvanceWindow,
  type ExtensionRequest,
} from "./season";

export type RtaAction =
  "request" | "grant" | "deny" | "change" | "repost" | "status" | "resend";
export type RtaInput = {
  action: RtaAction;
  year: number;
  stage: number;
  version?: string;
  player?: number;
  team?: string;
  id?: string;
  time?: string;
  reason?: string;
  roomOnly?: boolean;
};
export class RtaError extends Error {}
export function localInput(t: number) {
  const d = new Date(t);
  return new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function localLabel(value: string) {
  return new Date(value).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}
export function expected(r: ExtensionRequest) {
  return r.expectedPlayAt
    ? localLabel(r.expectedPlayAt)
    : formatReminderDate(r.requestedUntilDate);
}
export function timeValue(value: string) {
  const t = Date.parse(value);
  if (!Number.isFinite(t) || localInput(t) !== value)
    throw new RtaError("Choose a valid local date and time.");
  return new Date(t).toISOString();
}
export function exactWindow(value: string): AdvanceWindow {
  const at = new Date(value);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: REMINDER_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return {
    date: [part("year"), part("month"), part("day")].join("-"),
    startHour: Number(part("hour")),
    endHour: Number(part("hour")),
    exactAt: at.toISOString(),
  };
}
export function deadline(room: SeasonData) {
  return room.advanceWindow
    ? formatAdvanceWindow(room.advanceWindow)
    : "To be announced";
}
export function activeRequest(room: SeasonData, player: number) {
  const rows = room.extensionRequests.filter(
    (r) => r.playerId === player && r.week === room.currentWeek,
  );
  return (
    rows.find((r) => r.status === "pending") ||
    rows.find((r) => r.status === "granted") ||
    rows.at(-1)
  );
}
export function groups(room: SeasonData, gameReady: number[]) {
  const ready = new Set([
    ...readyPlayerIdsForWeek(room, room.currentWeek),
    ...gameReady,
  ]);
  const out = {
    waiting: [] as string[],
    ready: [] as string[],
    away: [] as string[],
    silent: [] as string[],
    cpu: [] as string[],
  };
  for (const p of room.players) {
    const key = cpuAt(room, p.team, room.currentWeek)
      ? "cpu"
      : ready.has(p.id)
        ? "ready"
        : p.onVacation
          ? "away"
          : p.noResponse24h
            ? "silent"
            : "waiting";
    out[key].push(p.team || p.name);
  }
  for (const values of Object.values(out)) values.sort();
  return out;
}
function time(input: RtaInput, now: number) {
  const value = input.time;
  if (
    typeof value !== "string" ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value ||
    Date.parse(value) <= now
  )
    throw new RtaError("Choose a date and time in the future.");
  return value;
}
export function applyRta(
  room: SeasonData,
  input: RtaInput,
  actor: { owner: boolean; playerName?: string },
  now = Date.now(),
): { next?: SeasonData; request?: ExtensionRequest } {
  if (input?.year !== room.seasonYear || input?.stage !== room.currentWeek)
    throw new RtaError("The league week changed. Refresh first.");
  const { action } = input;
  const stamp = new Date(now).toISOString();
  if (action === "request") {
    const candidates = room.players.filter(
      (p) =>
        actor.playerName &&
        p.name.toLowerCase() === actor.playerName.toLowerCase(),
    );
    const p = candidates[0];
    if (
      candidates.length !== 1 ||
      p.id !== input.player ||
      p.team !== input.team ||
      cpuAt(room, p.team, room.currentWeek)
    )
      throw new RtaError("Sign in with your active team.");
    if (readyPlayerIdsForWeek(room, room.currentWeek).includes(p.id))
      throw new RtaError("Your team already checked in.");
    const previous = activeRequest(room, p.id);
    if (previous && previous.status !== "denied")
      throw new RtaError("Your team already has an extension request.");
    const reason =
      typeof input.reason === "string"
        ? input.reason.trim().replace(/\s+/g, " ")
        : "";
    if (!reason || reason.length > 300)
      throw new RtaError("Enter a reason of up to 300 characters.");
    const expectedPlayAt = time(input, now);
    const request: ExtensionRequest = {
      id: crypto.randomUUID(),
      playerId: p.id,
      requestedAt: stamp,
      reason,
      week: room.currentWeek,
      expectedPlayAt,
      requestedUntilDate: exactWindow(expectedPlayAt).date,
      status: "pending",
    };
    return {
      next: {
        ...room,
        extensionRequests: [...room.extensionRequests, request],
      },
      request,
    };
  }
  if (!actor.owner) throw new RtaError("Commissioner access required.");
  if (action === "status") return {};
  if (action === "repost") {
    if (!room.advanceWindow || deadline(room) === "Not set")
      throw new RtaError("Set the advance time first.");
    return {};
  }
  if (action === "change")
    return { next: { ...room, advanceWindow: exactWindow(time(input, now)) } };
  const matches = room.extensionRequests.filter(
    (r) => r.id === input.id && r.week === room.currentWeek,
  );
  if (matches.length !== 1)
    throw new RtaError("Refresh and select a request for this week.");
  const current = matches[0];
  if (action === "resend") return { request: current };
  if ((action !== "grant" && action !== "deny") || current.status !== "pending")
    throw new RtaError("Choose a pending request.");
  const until = action === "grant" ? time(input, now) : undefined;
  // Older advance windows store a league date and whole hours in Eastern time.
  const window = room.advanceWindow;
  const proposed = until ? exactWindow(until) : undefined;
  if (
    until &&
    proposed &&
    window &&
    !window.customText?.trim() &&
    (window.exactAt
      ? Date.parse(until) <= Date.parse(window.exactAt)
      : proposed.date < window.date ||
        (proposed.date === window.date &&
          (proposed.endHour < window.endHour ||
            (proposed.endHour === window.endHour &&
              new Date(until).getUTCMinutes() === 0))))
  )
    throw new RtaError("Choose a later advance time to approve an extension.");
  if (
    until &&
    current.expectedPlayAt &&
    Date.parse(until) < Date.parse(current.expectedPlayAt)
  )
    throw new RtaError("Set the advance at or after the expected play time.");
  const request: ExtensionRequest = {
    ...current,
    status: until ? "granted" : "denied",
    resolvedAt: stamp,
    ...(until ? { grantedUntil: until } : {}),
  };
  return {
    request,
    next: {
      ...room,
      ...(proposed ? { advanceWindow: proposed } : {}),
      extensionRequests: room.extensionRequests.map((r) =>
        r === current ? request : r,
      ),
    },
  };
}
