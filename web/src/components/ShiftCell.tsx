import type { Engineer, RotationSlot } from "../api/types";
import { engineerColor } from "../utils/engineerColor";

interface Props {
  date: Date;
  slot?: RotationSlot;
  isToday: boolean;
  isBlockStart: boolean;
  dimmed: boolean;
  engineersById: Map<string, Engineer>;
}

function displayName(id: string, engineersById: Map<string, Engineer>): string {
  return engineersById.get(id)?.name ?? `${id.slice(0, 6)}…`;
}

export function ShiftCell({ date, slot, isToday, isBlockStart, dimmed, engineersById }: Props) {
  const classNames = ["shift-cell"];
  if (isToday) classNames.push("today");
  if (isBlockStart) classNames.push("block-start");
  if (dimmed) classNames.push("dimmed");

  const style = slot ? { backgroundColor: `${engineerColor(slot.primaryEngineerId)}1a` } : undefined;

  return (
    <div className={classNames.join(" ")} style={style}>
      <div className="cell-date">{date.getUTCDate()}</div>
      {slot ? (
        <div className="cell-assignments">
          <div className="primary" style={{ color: engineerColor(slot.primaryEngineerId) }}>
            {displayName(slot.primaryEngineerId, engineersById)}
          </div>
          <div className="secondary" style={{ color: engineerColor(slot.secondaryEngineerId) }}>
            {displayName(slot.secondaryEngineerId, engineersById)}
          </div>
        </div>
      ) : (
        <div className="cell-empty">Unscheduled</div>
      )}
    </div>
  );
}
