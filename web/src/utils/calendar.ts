import type { RotationSlot } from "../api/types";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function startOfMonthUTC(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export function addMonthsUTC(date: Date, delta: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1));
}

export function isSameUTCDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

/** The 7-column visible grid range for a month, padded out to full weeks (Sun-Sat). */
export function monthGridRange(monthStart: Date): { gridStart: Date; gridEnd: Date } {
  const firstWeekday = monthStart.getUTCDay();
  const gridStart = new Date(monthStart.getTime() - firstWeekday * DAY_MS);

  const nextMonthStart = addMonthsUTC(monthStart, 1);
  const lastDayOfMonth = new Date(nextMonthStart.getTime() - DAY_MS);
  const lastWeekday = lastDayOfMonth.getUTCDay();
  const gridEnd = new Date(nextMonthStart.getTime() + (6 - lastWeekday) * DAY_MS);

  return { gridStart, gridEnd };
}

export function daysInRange(gridStart: Date, gridEnd: Date): Date[] {
  const days: Date[] = [];
  for (let t = gridStart.getTime(); t < gridEnd.getTime(); t += DAY_MS) {
    days.push(new Date(t));
  }
  return days;
}

/**
 * The slot covering a given day, using the same half-open interval
 * convention as the backend: slot.startDate <= day < slot.endDate
 * (mirrors `rangesOverlap` in the API's src/domain/types.ts).
 */
export function slotForDay(slots: RotationSlot[], day: Date): RotationSlot | undefined {
  return slots.find((slot) => {
    const start = new Date(slot.startDate).getTime();
    const end = new Date(slot.endDate).getTime();
    return start <= day.getTime() && day.getTime() < end;
  });
}
