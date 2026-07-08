import { describe, expect, it } from "vitest";
import type { RotationSlot } from "../api/types";
import { daysInRange, isSameUTCDay, monthGridRange, slotForDay, startOfMonthUTC } from "./calendar";

function slot(overrides: Partial<RotationSlot> = {}): RotationSlot {
  return {
    id: "slot-1",
    teamId: "team-1",
    startDate: "2026-01-01T00:00:00.000Z",
    endDate: "2026-01-08T00:00:00.000Z",
    primaryEngineerId: "eng-a",
    secondaryEngineerId: "eng-b",
    ...overrides,
  };
}

describe("monthGridRange", () => {
  it("pads a month starting on Sunday to start exactly on that Sunday", () => {
    // 2026-02-01 is a Sunday.
    const monthStart = new Date("2026-02-01T00:00:00.000Z");
    const { gridStart } = monthGridRange(monthStart);
    expect(gridStart.toISOString()).toBe("2026-02-01T00:00:00.000Z");
  });

  it("pads a month not starting on Sunday back to the preceding Sunday", () => {
    // 2026-01-01 is a Thursday.
    const monthStart = new Date("2026-01-01T00:00:00.000Z");
    const { gridStart } = monthGridRange(monthStart);
    expect(gridStart.getUTCDay()).toBe(0);
    expect(gridStart.getTime()).toBeLessThan(monthStart.getTime());
  });

  it("pads the grid end forward to the following Saturday", () => {
    const monthStart = new Date("2026-01-01T00:00:00.000Z");
    const { gridEnd } = monthGridRange(monthStart);
    // gridEnd is exclusive, so the last visible day is one day before it.
    const lastVisibleDay = new Date(gridEnd.getTime() - 24 * 60 * 60 * 1000);
    expect(lastVisibleDay.getUTCDay()).toBe(6);
  });

  it("produces a grid whose day count is a multiple of 7", () => {
    const monthStart = startOfMonthUTC(new Date("2026-03-15T00:00:00.000Z"));
    const { gridStart, gridEnd } = monthGridRange(monthStart);
    const days = daysInRange(gridStart, gridEnd);
    expect(days.length % 7).toBe(0);
  });
});

describe("slotForDay", () => {
  it("returns the slot covering a day within its range", () => {
    const slots = [slot()];
    const day = new Date("2026-01-04T00:00:00.000Z");
    expect(slotForDay(slots, day)?.id).toBe("slot-1");
  });

  it("treats the slot's start date as inclusive", () => {
    const slots = [slot()];
    expect(slotForDay(slots, new Date("2026-01-01T00:00:00.000Z"))?.id).toBe("slot-1");
  });

  it("treats the slot's end date as exclusive (boundary day belongs to the next slot)", () => {
    const first = slot({ id: "slot-1", endDate: "2026-01-08T00:00:00.000Z" });
    const second = slot({
      id: "slot-2",
      startDate: "2026-01-08T00:00:00.000Z",
      endDate: "2026-01-15T00:00:00.000Z",
      primaryEngineerId: "eng-c",
      secondaryEngineerId: "eng-d",
    });
    const boundaryDay = new Date("2026-01-08T00:00:00.000Z");
    expect(slotForDay([first, second], boundaryDay)?.id).toBe("slot-2");
  });

  it("returns undefined when no slot covers the day (unscheduled)", () => {
    const slots = [slot()];
    const day = new Date("2027-06-01T00:00:00.000Z");
    expect(slotForDay(slots, day)).toBeUndefined();
  });

  it("groups every day of a multi-day shift under the same slot id", () => {
    const slots = [slot()]; // 2026-01-01 through 2026-01-08 (7 days)
    const days = [
      "2026-01-01T00:00:00.000Z",
      "2026-01-04T00:00:00.000Z",
      "2026-01-07T00:00:00.000Z",
    ].map((iso) => new Date(iso));
    for (const day of days) {
      expect(slotForDay(slots, day)?.id).toBe("slot-1");
    }
  });
});

describe("isSameUTCDay", () => {
  it("matches same-day dates regardless of time", () => {
    expect(isSameUTCDay(new Date("2026-01-01T00:00:00.000Z"), new Date("2026-01-01T23:59:59.999Z"))).toBe(true);
  });

  it("does not match different days", () => {
    expect(isSameUTCDay(new Date("2026-01-01T23:59:59.999Z"), new Date("2026-01-02T00:00:00.000Z"))).toBe(false);
  });
});
