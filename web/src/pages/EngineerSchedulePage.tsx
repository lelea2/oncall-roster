import { useEffect, useState } from "react";
import { getEngineerSchedule } from "../api/endpoints";
import type { Engineer, EngineerScheduleEntry } from "../api/types";
import { EngineerSearch } from "../components/EngineerSearch";
import { useTeams } from "../hooks/useTeams";
import { engineerColor } from "../utils/engineerColor";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { timeZone: "UTC" });
}

export function EngineerSchedulePage() {
  const [selected, setSelected] = useState<Engineer | null>(null);
  const [entries, setEntries] = useState<EngineerScheduleEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { byId: teamsById } = useTeams();

  useEffect(() => {
    if (!selected) {
      setEntries([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getEngineerSchedule(selected.id)
      .then((result) => {
        if (!cancelled) setEntries(result);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  return (
    <div className="engineer-schedule-page">
      <EngineerSearch onSelect={setSelected} selectedEngineerId={selected?.id} />
      {selected && (
        <div className="engineer-shift-list">
          <h2 style={{ color: engineerColor(selected.id) }}>{selected.name}&rsquo;s oncall shifts</h2>
          {loading && <p className="hint">Loading...</p>}
          {error && <p className="error">{error}</p>}
          {!loading && entries.length === 0 && <p className="hint">No upcoming oncall shifts.</p>}
          <ul className="shift-list">
            {entries.map((entry) => (
              <li key={`${entry.id}-${entry.role}`}>
                <span className={`role-badge ${entry.role}`}>
                  {entry.role === "primary" ? "Primary" : "Secondary"}
                </span>
                <span className="team-name">{teamsById.get(entry.teamId)?.name ?? entry.teamId}</span>
                <span className="date-range">
                  {formatDate(entry.startDate)} &ndash; {formatDate(entry.endDate)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
