import { useEffect, useMemo, useState } from "react";
import { listTeams } from "../api/endpoints";
import type { Team } from "../api/types";

export function useTeams() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listTeams()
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
  }, []);

  const byId = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  return { teams, byId, loading, error };
}
