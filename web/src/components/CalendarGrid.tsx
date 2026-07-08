import { useEffect, useMemo, useState } from "react";
import { getTeamSchedule } from "../api/endpoints";
import type { Engineer, RotationSlot } from "../api/types";
import {
  addMonthsUTC,
  daysInRange,
  isSameUTCDay,
  monthGridRange,
  slotForDay,
  startOfMonthUTC,
  WEEKDAY_LABELS,
} from "../utils/calendar";
import { ShiftCell } from "./ShiftCell";

interface Props {
  teamId: string;
  engineersById: Map<string, Engineer>;
}

export function CalendarGrid({ teamId, engineersById }: Props) {
  const [monthStart, setMonthStart] = useState(() => startOfMonthUTC(new Date()));
  const [slots, setSlots] = useState<RotationSlot[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { gridStart, gridEnd } = useMemo(() => monthGridRange(monthStart), [monthStart]);
  const days = useMemo(() => daysInRange(gridStart, gridEnd), [gridStart, gridEnd]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getTeamSchedule(teamId, gridStart.toISOString(), gridEnd.toISOString())
      .then((result) => {
        if (!cancelled) setSlots(result);
      })
      .catch((err) => {
        if (!cancelled) {
          setSlots([]);
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [teamId, gridStart, gridEnd]);

  const today = new Date();

  return (
    <div className="calendar-grid">
      <div className="calendar-header">
        <button type="button" onClick={() => setMonthStart((m) => addMonthsUTC(m, -1))}>
          &larr; Prev
        </button>
        <h3>
          {monthStart.toLocaleDateString(undefined, {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}
        </h3>
        <button type="button" onClick={() => setMonthStart((m) => addMonthsUTC(m, 1))}>
          Next &rarr;
        </button>
      </div>

      {loading && <p className="hint">Loading schedule...</p>}
      {error && <p className="error">{error}</p>}

      <div className="calendar-weekdays">
        {WEEKDAY_LABELS.map((label) => (
          <div key={label} className="weekday-label">
            {label}
          </div>
        ))}
      </div>

      <div className="calendar-days">
        {days.map((day) => {
          const slot = slotForDay(slots, day);
          const previousDay = new Date(day.getTime() - 24 * 60 * 60 * 1000);
          const previousSlot = slotForDay(slots, previousDay);
          const isBlockStart = slot?.id !== previousSlot?.id;
          const inCurrentMonth = day.getUTCMonth() === monthStart.getUTCMonth();

          return (
            <ShiftCell
              key={day.toISOString()}
              date={day}
              slot={slot}
              isToday={isSameUTCDay(day, today)}
              isBlockStart={isBlockStart}
              dimmed={!inCurrentMonth}
              engineersById={engineersById}
            />
          );
        })}
      </div>
    </div>
  );
}
