import { describe, expect, it } from "vitest";
import { createInMemoryContext } from "../src/api/context.js";

async function setupTeamWithSchedule(engineerCount: number, horizonDays = 70, shiftLengthDays = 7) {
  const context = createInMemoryContext();
  const team = await context.teamService.createTeam({
    name: "Test Team",
    rotationConfig: { shiftLengthDays, timezone: "UTC" },
  });

  const engineers = [];
  for (let i = 0; i < engineerCount; i++) {
    const engineer = await context.engineerService.createEngineer({ name: `Eng ${i}`, email: `eng${i}@x.com` });
    await context.teamService.addMember(team.id, engineer.id);
    engineers.push(engineer);
  }

  const from = new Date("2026-01-01T00:00:00.000Z");
  const slots = await context.schedulingService.generateSchedule(team.id, horizonDays, from);
  return { context, team, engineers, slots, from };
}

describe("SwapService.getSuggestions", () => {
  it("returns an empty array when the PTO doesn't conflict with any slot", async () => {
    const { context, slots } = await setupTeamWithSchedule(4);
    const { pto } = await context.ptoService.registerPTO({
      engineerId: slots[0].primaryEngineerId,
      startDate: new Date("2027-01-01T00:00:00.000Z"),
      endDate: new Date("2027-01-08T00:00:00.000Z"),
      status: "approved",
    });
    const suggestions = await context.swapService.getSuggestions(pto.id);
    expect(suggestions).toHaveLength(0);
  });

  it("excludes the requester and the slot's other role-holder from candidates (regression)", async () => {
    // Regression test: suggestions once included the current secondary as a
    // candidate to replace the primary, which after accepting produced a
    // slot with the same engineer as both primary and secondary.
    const { context, slots } = await setupTeamWithSchedule(4);
    const conflictSlot = slots[0];
    const { pto } = await context.ptoService.registerPTO({
      engineerId: conflictSlot.primaryEngineerId,
      startDate: conflictSlot.startDate,
      endDate: conflictSlot.endDate,
      status: "approved",
    });
    const suggestions = await context.swapService.getSuggestions(pto.id);
    const candidateIds = suggestions.map((s) => s.candidateEngineerId);
    expect(candidateIds).not.toContain(conflictSlot.primaryEngineerId);
    expect(candidateIds).not.toContain(conflictSlot.secondaryEngineerId);
  });

  it("returns at most 5 suggestions sorted by soonest next oncall after PTO ends", async () => {
    const { context, slots } = await setupTeamWithSchedule(8, 70);
    const conflictSlot = slots[0];
    const { pto } = await context.ptoService.registerPTO({
      engineerId: conflictSlot.primaryEngineerId,
      startDate: conflictSlot.startDate,
      endDate: conflictSlot.endDate,
      status: "approved",
    });
    const suggestions = await context.swapService.getSuggestions(pto.id);
    expect(suggestions.length).toBeLessThanOrEqual(5);
    const times = suggestions.map((s) => (s.nextOncallDate ? s.nextOncallDate.getTime() : Infinity));
    const sorted = [...times].sort((a, b) => a - b);
    expect(times).toEqual(sorted);
  });

  it("excludes candidates who have their own PTO overlapping the conflicting slot", async () => {
    const { context, slots, engineers } = await setupTeamWithSchedule(3);
    const conflictSlot = slots[0];
    const otherEngineer = engineers.find(
      (e) => e.id !== conflictSlot.primaryEngineerId && e.id !== conflictSlot.secondaryEngineerId,
    )!;
    await context.ptoService.registerPTO({
      engineerId: otherEngineer.id,
      startDate: conflictSlot.startDate,
      endDate: conflictSlot.endDate,
      status: "approved",
    });
    const { pto } = await context.ptoService.registerPTO({
      engineerId: conflictSlot.primaryEngineerId,
      startDate: conflictSlot.startDate,
      endDate: conflictSlot.endDate,
      status: "approved",
    });
    const suggestions = await context.swapService.getSuggestions(pto.id);
    expect(suggestions.map((s) => s.candidateEngineerId)).not.toContain(otherEngineer.id);
  });

  it("throws when the PTO does not exist", async () => {
    const context = createInMemoryContext();
    await expect(context.swapService.getSuggestions("does-not-exist")).rejects.toThrow(/PTO not found/);
  });
});

describe("SwapService.createSwapRequest", () => {
  it("creates a proposed swap request", async () => {
    const { context, slots, engineers } = await setupTeamWithSchedule(4);
    const slot = slots[0];
    const candidate = engineers.find((e) => e.id !== slot.primaryEngineerId && e.id !== slot.secondaryEngineerId)!;
    const req = await context.swapService.createSwapRequest({
      teamId: slot.teamId,
      rotationSlotId: slot.id,
      requestingEngineerId: slot.primaryEngineerId,
      reason: "PTO conflict",
      candidateEngineerId: candidate.id,
    });
    expect(req.status).toBe("proposed");
  });

  it("throws when the requester is not assigned to the slot", async () => {
    const { context, slots, engineers } = await setupTeamWithSchedule(4);
    const slot = slots[0];
    const outsider = engineers.find((e) => e.id !== slot.primaryEngineerId && e.id !== slot.secondaryEngineerId)!;
    const candidate = engineers.find(
      (e) => e.id !== slot.primaryEngineerId && e.id !== slot.secondaryEngineerId && e.id !== outsider.id,
    )!;
    await expect(
      context.swapService.createSwapRequest({
        teamId: slot.teamId,
        rotationSlotId: slot.id,
        requestingEngineerId: outsider.id,
        reason: "test",
        candidateEngineerId: candidate.id,
      }),
    ).rejects.toThrow(/is not assigned to slot/);
  });

  it("throws when the candidate is already assigned to the slot (regression)", async () => {
    const { context, slots } = await setupTeamWithSchedule(4);
    const slot = slots[0];
    await expect(
      context.swapService.createSwapRequest({
        teamId: slot.teamId,
        rotationSlotId: slot.id,
        requestingEngineerId: slot.primaryEngineerId,
        reason: "test",
        candidateEngineerId: slot.secondaryEngineerId,
      }),
    ).rejects.toThrow(/is already assigned to slot/);
  });
});

describe("SwapService.acceptSwap / rejectSwap", () => {
  it("swaps the requester's role for the candidate and propagates continuity to the next slot", async () => {
    const { context, slots, engineers } = await setupTeamWithSchedule(4);
    const slot = slots[0];
    const nextSlot = slots[1];
    const oldSecondary = slot.secondaryEngineerId;
    const candidate = engineers.find((e) => e.id !== slot.primaryEngineerId && e.id !== slot.secondaryEngineerId)!;

    const req = await context.swapService.createSwapRequest({
      teamId: slot.teamId,
      rotationSlotId: slot.id,
      requestingEngineerId: oldSecondary,
      reason: "PTO conflict",
      candidateEngineerId: candidate.id,
    });

    const updatedSlot = await context.swapService.acceptSwap(req.id);
    expect(updatedSlot.secondaryEngineerId).toBe(candidate.id);
    expect(updatedSlot.primaryEngineerId).not.toBe(updatedSlot.secondaryEngineerId);

    const appliedRequest = await context.swapService.getSwapRequestById(req.id);
    expect(appliedRequest?.status).toBe("applied");

    if (nextSlot.primaryEngineerId === oldSecondary) {
      const schedule = await context.schedulingService.getSchedule(slot.teamId, {
        startDate: nextSlot.startDate,
        endDate: nextSlot.endDate,
      });
      const refreshedNextSlot = schedule.find((s) => s.id === nextSlot.id)!;
      expect(refreshedNextSlot.primaryEngineerId).toBe(candidate.id);
    }
  });

  it("does not alter the following slot when the requester was primary (continuity only depends on secondary)", async () => {
    const { context, slots, engineers } = await setupTeamWithSchedule(4);
    const slot = slots[0];
    const nextSlot = slots[1];
    const candidate = engineers.find((e) => e.id !== slot.primaryEngineerId && e.id !== slot.secondaryEngineerId)!;

    const req = await context.swapService.createSwapRequest({
      teamId: slot.teamId,
      rotationSlotId: slot.id,
      requestingEngineerId: slot.primaryEngineerId,
      reason: "PTO conflict",
      candidateEngineerId: candidate.id,
    });
    await context.swapService.acceptSwap(req.id);

    const schedule = await context.schedulingService.getSchedule(slot.teamId, {
      startDate: nextSlot.startDate,
      endDate: nextSlot.endDate,
    });
    const refreshedNextSlot = schedule.find((s) => s.id === nextSlot.id)!;
    expect(refreshedNextSlot.primaryEngineerId).toBe(nextSlot.primaryEngineerId);
  });

  it("throws when accepting a swap request that isn't in proposed state", async () => {
    const { context, slots, engineers } = await setupTeamWithSchedule(4);
    const slot = slots[0];
    const candidate = engineers.find((e) => e.id !== slot.primaryEngineerId && e.id !== slot.secondaryEngineerId)!;
    const req = await context.swapService.createSwapRequest({
      teamId: slot.teamId,
      rotationSlotId: slot.id,
      requestingEngineerId: slot.primaryEngineerId,
      reason: "test",
      candidateEngineerId: candidate.id,
    });
    await context.swapService.acceptSwap(req.id);
    await expect(context.swapService.acceptSwap(req.id)).rejects.toThrow(/not in proposed state/);
  });

  it("rejects a swap request", async () => {
    const { context, slots, engineers } = await setupTeamWithSchedule(4);
    const slot = slots[0];
    const candidate = engineers.find((e) => e.id !== slot.primaryEngineerId && e.id !== slot.secondaryEngineerId)!;
    const req = await context.swapService.createSwapRequest({
      teamId: slot.teamId,
      rotationSlotId: slot.id,
      requestingEngineerId: slot.primaryEngineerId,
      reason: "test",
      candidateEngineerId: candidate.id,
    });
    const rejected = await context.swapService.rejectSwap(req.id);
    expect(rejected.status).toBe("rejected");
  });
});
