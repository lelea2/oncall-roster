import { describe, expect, it } from "vitest";
import { createInMemoryContext } from "../src/api/context.js";

async function setupTeamWithSchedule(engineerCount: number, horizonDays = 21, shiftLengthDays = 7) {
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

describe("PTOService.registerPTO", () => {
  it("reports a conflict when PTO overlaps an assigned slot", async () => {
    const { context, slots } = await setupTeamWithSchedule(4);
    const result = await context.ptoService.registerPTO({
      engineerId: slots[0].primaryEngineerId,
      startDate: slots[0].startDate,
      endDate: slots[0].endDate,
      status: "approved",
    });
    expect(result.conflictingSlots).toHaveLength(1);
    expect(result.conflictingSlots[0].id).toBe(slots[0].id);
  });

  it("reports no conflict when the PTO range doesn't overlap any of the engineer's slots", async () => {
    const { context, slots } = await setupTeamWithSchedule(4);
    const result = await context.ptoService.registerPTO({
      engineerId: slots[0].primaryEngineerId,
      startDate: new Date("2027-01-01T00:00:00.000Z"),
      endDate: new Date("2027-01-08T00:00:00.000Z"),
      status: "approved",
    });
    expect(result.conflictingSlots).toHaveLength(0);
  });

  it("only flags conflicts for slots where the engineer is primary or secondary", async () => {
    const { context, slots, engineers } = await setupTeamWithSchedule(4);
    const uninvolved = engineers.find(
      (e) => e.id !== slots[0].primaryEngineerId && e.id !== slots[0].secondaryEngineerId,
    )!;
    const result = await context.ptoService.registerPTO({
      engineerId: uninvolved.id,
      startDate: slots[0].startDate,
      endDate: slots[0].endDate,
      status: "approved",
    });
    // uninvolved engineer may or may not be on slot0, but if they are we
    // should see a conflict; if not, none. Assert consistency instead of a
    // fixed count so the test doesn't depend on which engineer got picked.
    const onSlot0 = slots[0].primaryEngineerId === uninvolved.id || slots[0].secondaryEngineerId === uninvolved.id;
    expect(result.conflictingSlots.length > 0).toBe(onSlot0);
  });

  it("throws when the engineer does not exist", async () => {
    const context = createInMemoryContext();
    await expect(
      context.ptoService.registerPTO({
        engineerId: "does-not-exist",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
        endDate: new Date("2026-01-08T00:00:00.000Z"),
        status: "approved",
      }),
    ).rejects.toThrow(/Engineer not found/);
  });

  it("lists PTO for an engineer", async () => {
    const { context, slots } = await setupTeamWithSchedule(4);
    const engineerId = slots[0].primaryEngineerId;
    await context.ptoService.registerPTO({
      engineerId,
      startDate: slots[0].startDate,
      endDate: slots[0].endDate,
      status: "approved",
    });
    const list = await context.ptoService.getPTOForEngineer(engineerId);
    expect(list).toHaveLength(1);
    expect(list[0].engineerId).toBe(engineerId);
  });
});
