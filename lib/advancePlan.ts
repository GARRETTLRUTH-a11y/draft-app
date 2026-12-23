import { REMINDER_TIMEZONE, type AdvanceWindow } from "./season";
import { localKickoff } from "./kickoffTime";
export function exactWindow(value: string): AdvanceWindow {
  const { day, time } = easternFields(value)!;
  const hour = Number(time.slice(0, 2));
  return {
    date: day,
    startHour: hour,
    endHour: hour,
    exactAt: new Date(value).toISOString(),
  };
}
export type AdvancePlan = {
  deadline?: string;
  startAt?: string;
  endAt?: string;
};
export const requiredPlan =
  "Choose a time, a window or a custom message before publishing.";
export function realMessage(text: string) {
  const plain = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
  return (
    !!plain &&
    !/^(notset|unset|none|na|tba|tbd|undefined|null|tobeannounced|tobedetermined)$/.test(
      plain,
    )
  );
}
export function advancePlan(
  input: AdvancePlan,
  now: number,
): { window: AdvanceWindow | null; error: string } {
  if (
    [input.deadline, input.startAt, input.endAt].some(
      (v) => v !== undefined && typeof v !== "string",
    )
  )
    return { window: null, error: requiredPlan };
  const text = input.deadline?.trim() || "";
  const { startAt, endAt } = input;
  const fail = (error: string) => ({ window: null, error });
  if (text) {
    if (
      startAt ||
      endAt ||
      text.length > 100 ||
      /[@<>\r\n]/.test(text) ||
      !realMessage(text)
    )
      return fail(requiredPlan);
    return {
      window: { date: "", startHour: 0, endHour: 0, customText: text },
      error: "",
    };
  }
  if (!startAt) return fail(requiredPlan);
  const valid = (s: string) =>
    typeof s === "string" &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString() === s;
  if (!valid(startAt) || Date.parse(startAt) <= now)
    return fail("Choose a future advance date and time.");
  if (
    endAt === "" ||
    (endAt && (!valid(endAt) || Date.parse(endAt) <= Date.parse(startAt)))
  )
    return fail("The end of the window must be later than the start.");
  const window = exactWindow(endAt || startAt);
  if (endAt) {
    window.startsAt = startAt;
    window.startHour = exactWindow(startAt).startHour;
  }
  return { window, error: "" };
}

export function easternFields(instant?: string) {
  if (!instant || !Number.isFinite(Date.parse(instant))) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: REMINDER_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return {
    day: [part("year"), part("month"), part("day")].join("-"),
    time: part("hour") + ":" + part("minute"),
  };
}
export function easternRange(
  day: string,
  from: string,
  to: string,
  endDay = day,
): AdvancePlan {
  return {
    startAt: localKickoff(day, from, REMINDER_TIMEZONE)?.at,
    endAt: localKickoff(endDay, to, REMINDER_TIMEZONE)?.at ?? "",
    deadline: "",
  };
}
