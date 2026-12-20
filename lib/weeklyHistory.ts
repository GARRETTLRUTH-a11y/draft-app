import type { WeeklyView } from "./weeklyPreview";

export type Check = {
  checkedAt: string;
  year: number;
  stage: number;
  ready: number;
  finals: number;
  remaining: number;
};
export type Background = {
  latest: Check;
  prior?: Check;
  transition?: { from: number; at: string };
};

export function recordCheck(
  view: WeeklyView,
  checkedAt: string,
  last: Background | null,
): Background {
  const { review, summary, details } = view;
  const latest = {
    checkedAt,
    year: review.week.year,
    stage: review.week.stage,
    ready: summary.ready + summary.additions,
    finals: summary.finals,
    remaining: details.remaining,
  };
  if (!last || last.latest.year !== latest.year) return { latest };
  if (Date.parse(last.latest.checkedAt) >= Date.parse(checkedAt)) return last;
  const prev = last.latest;
  if (prev.stage !== latest.stage)
    return {
      latest,
      transition:
        prev.stage < latest.stage
          ? { from: prev.stage, at: checkedAt }
          : undefined,
    };
  const changed =
    prev.ready !== latest.ready ||
    prev.finals !== latest.finals ||
    prev.remaining !== latest.remaining;
  return {
    latest,
    prior: changed ? prev : last.prior,
    transition: last.transition,
  };
}
