import { useEffect, useState } from "react";
import { getCurrentOncall } from "../api/endpoints";
import type { RotationSlot, Team } from "../api/types";
import { CalendarGrid } from "../components/CalendarGrid";
import { TeamSearch } from "../components/TeamSearch";
import { useEngineers } from "../hooks/useEngineers";
import { engineerColor } from "../utils/engineerColor";

export function TeamCalendarPage() {
  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const [current, setCurrent] = useState<RotationSlot | null>(null);
  const [currentError, setCurrentError] = useState<string | null>(null);
  const { byId: engineersById } = useEngineers();

  useEffect(() => {
    if (!selectedTeam) {
      setCurrent(null);
      setCurrentError(null);
      return;
    }
    let cancelled = false;
    setCurrentError(null);
    getCurrentOncall(selectedTeam.id)
      .then((slot) => {
        if (!cancelled) setCurrent(slot);
      })
      .catch((err) => {
        if (!cancelled) {
          setCurrent(null);
          setCurrentError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedTeam]);

  return (
    <div className="team-calendar-page">
      <TeamSearch onSelect={setSelectedTeam} selectedTeamId={selectedTeam?.id} />
      {selectedTeam && (
        <div className="team-detail">
          <h2>{selectedTeam.name}</h2>
          <div className="current-oncall">
            {current ? (
              <p>
                Currently oncall:{" "}
                <strong style={{ color: engineerColor(current.primaryEngineerId) }}>
                  {engineersById.get(current.primaryEngineerId)?.name ?? current.primaryEngineerId}
                </strong>{" "}
                (primary),{" "}
                <span style={{ color: engineerColor(current.secondaryEngineerId) }}>
                  {engineersById.get(current.secondaryEngineerId)?.name ?? current.secondaryEngineerId}
                </span>{" "}
                (secondary)
              </p>
            ) : (
              <p className="hint">{currentError ?? "No current oncall shift for this team."}</p>
            )}
          </div>
          <CalendarGrid teamId={selectedTeam.id} engineersById={engineersById} />
        </div>
      )}
    </div>
  );
}
