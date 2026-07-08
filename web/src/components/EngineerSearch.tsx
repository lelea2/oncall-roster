import { useMemo, useState } from "react";
import { useEngineers } from "../hooks/useEngineers";
import type { Engineer } from "../api/types";

interface Props {
  onSelect: (engineer: Engineer) => void;
  selectedEngineerId?: string;
}

/**
 * Client-side substring filter over the full engineer list (§12.5 — no
 * server-side search endpoint needed at expected engineer-list sizes).
 */
export function EngineerSearch({ onSelect, selectedEngineerId }: Props) {
  const [query, setQuery] = useState("");
  const { engineers, loading, error } = useEngineers();

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return engineers;
    return engineers.filter(
      (e) => e.name.toLowerCase().includes(needle) || e.email.toLowerCase().includes(needle),
    );
  }, [engineers, query]);

  return (
    <div className="search-panel">
      <input
        type="text"
        placeholder="Search engineers by name or email..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {loading && <p className="hint">Loading...</p>}
      {error && <p className="error">{error}</p>}
      <ul className="search-results">
        {filtered.map((engineer) => (
          <li key={engineer.id}>
            <button
              type="button"
              className={engineer.id === selectedEngineerId ? "selected" : ""}
              onClick={() => onSelect(engineer)}
            >
              {engineer.name} <span className="muted">{engineer.email}</span>
            </button>
          </li>
        ))}
        {!loading && filtered.length === 0 && <li className="hint">No engineers found.</li>}
      </ul>
    </div>
  );
}
