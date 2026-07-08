import { useEffect, useMemo, useState } from "react";
import { listEngineers } from "../api/endpoints";
import type { Engineer } from "../api/types";

export function useEngineers() {
  const [engineers, setEngineers] = useState<Engineer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listEngineers()
      .then((result) => {
        if (!cancelled) setEngineers(result);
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

  const byId = useMemo(() => new Map(engineers.map((e) => [e.id, e])), [engineers]);

  return { engineers, byId, loading, error };
}
