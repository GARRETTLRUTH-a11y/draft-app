import { weekButtons } from "./discordCards";
import { queue } from "./discordOutbox";
import type { ReminderSchedule } from "./season";
import type { Patch } from "./roomPreview";
// This branch has no Discord transport. Due messages are archived for review.
export function dueReminders(
  p: Patch,
  list: ReminderSchedule[],
  text: { reminder: string; announcement: string },
  now: Date,
  stage = p.stage,
) {
  const fields = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (k: string) => fields.find((t) => t.type === k)!.value;
  const date = [get("year"), get("month"), get("day")].join("-");
  const minutes = Number(get("hour")) * 60 + Number(get("minute"));
  const next = structuredClone(p);
  next.reminders = list.map((r) => {
    const [hour, min] = r.time.split(":").map(Number);
    const age = minutes - hour * 60 - min;
    if (
      !r.enabled ||
      r.lastSentDate === date ||
      !(age >= 0 && age < 60) ||
      (r.oneTime
        ? r.date !== date
        : !r.daysOfWeek.includes(new Date(date).getUTCDay()))
    )
      return r;
    queue(next, {
      channel: "weekly",
      controls: weekButtons(p.season, stage),
      name: "Scheduled reminder · " + r.time + " ET",
      time: now.toISOString(),
      text: (r.messageStyle === "limited"
        ? text.announcement
        : text.reminder
      ).replace(/@/g, "＠"),
    });
    next.version++;
    return { ...r, lastSentDate: date, enabled: !r.oneTime };
  });

  return next.version === p.version ? null : next;
}
