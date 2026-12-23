import { exactWindow } from "./rtaActions";
import type { AdvanceWindow } from "./season";

export type AdvancePlan = {
  deadline?: string;
  startAt?: string;
  endAt?: string;
};
export const requiredPlan =
  "Set the next advance time or enter a custom message before publishing.";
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
