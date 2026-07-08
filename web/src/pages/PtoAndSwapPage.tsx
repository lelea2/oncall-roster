import { useState, type FormEvent } from "react";
import { acceptSwap, createSwapRequest, getSwapSuggestions, registerPto, rejectSwap } from "../api/endpoints";
import type { Engineer, PTORegistrationResult, SwapRequest, SwapSuggestion } from "../api/types";
import { EngineerSearch } from "../components/EngineerSearch";
import { useEngineers } from "../hooks/useEngineers";
import { engineerColor } from "../utils/engineerColor";

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function PtoAndSwapPage() {
  const [requester, setRequester] = useState<Engineer | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [registration, setRegistration] = useState<PTORegistrationResult | null>(null);
  const [suggestions, setSuggestions] = useState<SwapSuggestion[]>([]);
  const [pendingRequests, setPendingRequests] = useState<SwapRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { byId: engineersById } = useEngineers();

  const conflictingSlot = registration?.conflictingSlots[0] ?? null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!requester || !startDate || !endDate) return;

    setSubmitting(true);
    setError(null);
    setSuggestions([]);
    setRegistration(null);
    try {
      const result = await registerPto({
        engineerId: requester.id,
        startDate: new Date(startDate).toISOString(),
        endDate: new Date(endDate).toISOString(),
        status: "approved",
      });
      setRegistration(result);
      if (result.conflictingSlots.length > 0) {
        const ranked = await getSwapSuggestions(result.pto.id);
        setSuggestions(ranked);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function proposeSwap(candidateEngineerId: string) {
    if (!conflictingSlot || !requester) return;
    setError(null);
    try {
      const req = await createSwapRequest({
        teamId: conflictingSlot.teamId,
        rotationSlotId: conflictingSlot.id,
        requestingEngineerId: requester.id,
        reason: "PTO conflict",
        candidateEngineerId,
      });
      setPendingRequests((prev) => [...prev, req]);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function respondToSwap(id: string, action: "accept" | "reject") {
    setError(null);
    try {
      if (action === "accept") {
        await acceptSwap(id);
      } else {
        await rejectSwap(id);
      }
      setPendingRequests((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status: action === "accept" ? "applied" : "rejected" } : r)),
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="pto-swap-page">
      <section>
        <h2>Register PTO</h2>
        <EngineerSearch onSelect={setRequester} selectedEngineerId={requester?.id} />
        <form onSubmit={handleSubmit} className="pto-form">
          <label>
            Start date
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
          </label>
          <label>
            End date
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
          </label>
          <button type="submit" disabled={!requester || submitting}>
            {submitting ? "Submitting..." : "Register PTO"}
          </button>
        </form>
        {error && <p className="error">{error}</p>}
      </section>

      {registration && (
        <section>
          <h3>Result</h3>
          {registration.conflictingSlots.length === 0 ? (
            <p className="hint">No conflicts — PTO registered with no oncall overlap.</p>
          ) : (
            <p>
              Conflicts with {registration.conflictingSlots.length} oncall slot(s), starting{" "}
              {conflictingSlot && new Date(conflictingSlot.startDate).toLocaleDateString(undefined, { timeZone: "UTC" })}.
            </p>
          )}
        </section>
      )}

      {suggestions.length > 0 && (
        <section>
          <h3>Swap suggestions (up to 5)</h3>
          <ul className="suggestion-list">
            {suggestions.map((s) => (
              <li key={s.candidateEngineerId}>
                <span style={{ color: engineerColor(s.candidateEngineerId) }}>
                  {engineersById.get(s.candidateEngineerId)?.name ?? s.candidateEngineerId}
                </span>
                <span className="muted">
                  {s.nextOncallDate
                    ? `next oncall ${new Date(s.nextOncallDate).toLocaleDateString(undefined, { timeZone: "UTC" })}`
                    : "no upcoming oncall scheduled"}
                </span>
                <button type="button" onClick={() => proposeSwap(s.candidateEngineerId)}>
                  Propose swap
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {pendingRequests.length > 0 && (
        <section>
          <h3>Swap requests</h3>
          <ul className="swap-request-list">
            {pendingRequests.map((req) => (
              <li key={req.id}>
                <span>
                  {engineersById.get(req.requestingEngineerId)?.name ?? req.requestingEngineerId} &rarr;{" "}
                  {engineersById.get(req.candidateEngineerId)?.name ?? req.candidateEngineerId}
                </span>
                <span className={`status-badge ${req.status}`}>{req.status}</span>
                {req.status === "proposed" && (
                  <>
                    <button type="button" onClick={() => respondToSwap(req.id, "accept")}>
                      Accept
                    </button>
                    <button type="button" onClick={() => respondToSwap(req.id, "reject")}>
                      Reject
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
