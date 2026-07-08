import { useEffect, useState } from "react";
import { listTeams, searchTeams } from "../api/endpoints";
import type { Team } from "../api/types";

interface Props {
  onSelect: (team: Team) => void;
  selectedTeamId?: string;
}

export function TeamSearch({ onSelect, selectedTeamId }: Props) {
  const [query, setQuery] = useState("");
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const fetcher = query.trim() ? searchTeams(query.trim()) : listTeams();
    fetcher
      .then((result) => {
        if (!cancelled) setTeams(result);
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
  }, [query]);

  return (
    <div className="search-panel">
      <input
        type="text"
        placeholder="Search teams by name..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {loading && <p className="hint">Loading...</p>}
      {error && <p className="error">{error}</p>}
      <ul className="search-results">
        {teams.map((team) => (
          <li key={team.id}>
            <button
              type="button"
              className={team.id === selectedTeamId ? "selected" : ""}
              onClick={() => onSelect(team)}
            >
              {team.name}
            </button>
          </li>
        ))}
        {!loading && teams.length === 0 && <li className="hint">No teams found.</li>}
      </ul>
    </div>
  );
}
