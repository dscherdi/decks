import { toLocalDateString } from "@decks/core";

/** The statistics screen's period choices; `dates` is a span the user picked. */
export type Timeframe = "week" | "30days" | "3months" | "12months" | "all" | "dates";

/** Whole local days, `from` to `to` inclusive, as `YYYY-MM-DD`. */
export interface DaySpan {
  from: string;
  to: string;
}

export type QuickPick = "thisWeek" | "lastWeek" | "thisMonth" | "lastMonth" | "thisYear" | "lastYear";

export const QUICK_PICKS: readonly QuickPick[] = ["thisWeek", "lastWeek", "thisMonth", "lastMonth", "thisYear", "lastYear"];

const NAMED_DAYS: Record<Exclude<Timeframe, "all" | "dates">, number> = {
  week: 7,
  "30days": 30,
  "3months": 90,
  "12months": 365,
};

/** Noon of a `YYYY-MM-DD` day, which day arithmetic can't push across midnight. */
export function noonOf(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(key: string, days: number): string {
  const date = noonOf(key);
  date.setDate(date.getDate() + days);
  return toLocalDateString(date);
}

/** The local midnight a `YYYY-MM-DD` day starts at. */
export function dayStart(key: string): Date {
  const date = noonOf(key);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function daysIn(span: DaySpan): number {
  return Math.max(1, Math.round((noonOf(span.to).getTime() - noonOf(span.from).getTime()) / 86_400_000) + 1);
}

/** The days a timeframe covers, ending today; all time starts at the first review, or today without one. */
export function spanOf(timeframe: Timeframe, now: Date, picked: DaySpan | null, firstReview: Date | null): DaySpan {
  const today = toLocalDateString(now);
  if (timeframe === "dates" && picked) return picked;
  if (timeframe === "all" || timeframe === "dates") {
    const first = firstReview ? toLocalDateString(firstReview) : today;
    return { from: first < today ? first : today, to: today };
  }
  return { from: addDays(today, -(NAMED_DAYS[timeframe] - 1)), to: today };
}

/** The span as instants: its first midnight up to the end of its last day, or now when that is sooner. */
export function rangeOf(span: DaySpan, now: Date): { start: Date; end: Date } {
  const end = dayStart(addDays(span.to, 1));
  return { start: dayStart(span.from), end: end.getTime() > now.getTime() ? new Date(now) : end };
}

/** A quick pick's days; weeks start on Monday, and the current ones end today. */
export function quickSpan(pick: QuickPick, now: Date): DaySpan {
  const today = toLocalDateString(now);
  const date = noonOf(today);
  const monday = addDays(today, -((date.getDay() + 6) % 7));
  const year = date.getFullYear();
  const month = date.getMonth();
  const key = (y: number, m: number, d: number) => toLocalDateString(new Date(y, m, d, 12));
  switch (pick) {
    case "thisWeek":
      return { from: monday, to: today };
    case "lastWeek":
      return { from: addDays(monday, -7), to: addDays(monday, -1) };
    case "thisMonth":
      return { from: key(year, month, 1), to: today };
    case "lastMonth":
      return { from: key(year, month - 1, 1), to: key(year, month, 0) };
    case "thisYear":
      return { from: key(year, 0, 1), to: today };
    case "lastYear":
      return { from: key(year - 1, 0, 1), to: key(year - 1, 11, 31) };
  }
}

/** Charts over the period group by day up to a month, by week up to four months, then by month. */
export function groupingOf(days: number): "day" | "week" | "month" {
  if (days <= 31) return "day";
  return days <= 124 ? "week" : "month";
}

/** Each day of the span, oldest first. */
export function daysOf(span: DaySpan): string[] {
  const out: string[] = [];
  for (let key = span.from; key <= span.to; key = addDays(key, 1)) out.push(key);
  return out;
}

export interface Activity {
  current: number;
  longest: number;
}

/** The streak running now and the longest one; a streak survives today being unstudied. */
export function streaksOf(counts: Map<string, number>, now: Date): Activity {
  const active = new Set<string>();
  for (const [date, count] of counts) if (count > 0) active.add(date);
  if (active.size === 0) return { current: 0, longest: 0 };
  const today = toLocalDateString(now);
  let cursor = active.has(today) ? today : addDays(today, -1);
  let current = 0;
  while (active.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }
  let longest = 0;
  let run = 0;
  let previous: string | null = null;
  for (const date of [...active].sort()) {
    run = previous !== null && addDays(previous, 1) === date ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = date;
  }
  return { current, longest };
}
