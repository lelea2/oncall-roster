import { describe, expect, it } from "vitest";
import { InMemoryEngineerRepository } from "../src/repositories/in-memory/engineer.repo.js";
import { InMemoryPTORepository } from "../src/repositories/in-memory/pto.repo.js";
import { InMemoryRotationRepository } from "../src/repositories/in-memory/rotation.repo.js";
import { InMemoryStore } from "../src/repositories/in-memory/store.js";
import { InMemoryTeamRepository } from "../src/repositories/in-memory/team.repo.js";
import { SchedulingService } from "../src/services/scheduling.service.js";

async function setupTeam(engineerCount: number, shiftLengthDays = 7) {
  const store = new InMemoryStore();
  const teamRepo = new InMemoryTeamRepository(store);
  const engineerRepo = new InMemoryEngineerRepository(store);
  const rotationRepo = new InMemoryRotationRepository(store);
  const ptoRepo = new InMemoryPTORepository(store);
  const scheduling = new SchedulingService(rotationRepo, ptoRepo, teamRepo, engineerRepo);

  const team = await teamRepo.create({
    name: "Test Team",
    rotationConfig: { shiftLengthDays, timezone: "UTC" },
  });

  const engineers = [];
  for (let i = 0; i < engineerCount; i++) {
    const engineer = await engineerRepo.create({ name: `Eng ${i}`, email: `eng${i}@x.com` });
    await teamRepo.addMember(team.id, engineer.id);
    engineers.push(engineer);
  }

  return { teamRepo, engineerRepo, rotationRepo, ptoRepo, scheduling, team, engineers };
}

describe("SchedulingService.generateSchedule", () => {
  it("spreads oncall load evenly across engineers within one shift length", async () => {
    const { scheduling, team } = await setupTeam(5, 7);
    const from = new Date("2026-01-01T00:00:00.000Z");
    const slots = await scheduling.generateSchedule(team.id, 70, from);

    const load = new Map<string, number>();
    for (const slot of slots) {
      load.set(slot.primaryEngineerId, (load.get(slot.primaryEngineerId) ?? 0) + 7);
      load.set(slot.secondaryEngineerId, (load.get(slot.secondaryEngineerId) ?? 0) + 7);
    }
    const loads = [...load.values()];
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(7);
  });

  it("never assigns an engineer with overlapping approved PTO", async () => {
    const { scheduling, ptoRepo, team, engineers } = await setupTeam(3, 7);
    const from = new Date("2026-01-01T00:00:00.000Z");
    const ptoEnd = new Date("2026-01-15T00:00:00.000Z");
    const ptoEngineer = engineers[0];

    await ptoRepo.create({
      engineerId: ptoEngineer.id,
      startDate: from,
      endDate: ptoEnd,
      status: "approved",
    });

    const slots = await scheduling.generateSchedule(team.id, 21, from);
    for (const slot of slots) {
      if (slot.startDate < ptoEnd) {
        expect(slot.primaryEngineerId).not.toBe(ptoEngineer.id);
        expect(slot.secondaryEngineerId).not.toBe(ptoEngineer.id);
      }
    }
  });

  it("promotes the previous secondary to the next slot's primary (continuity rule)", async () => {
    const { scheduling, team } = await setupTeam(4, 7);
    const slots = await scheduling.generateSchedule(team.id, 28, new Date("2026-01-01T00:00:00.000Z"));

    for (let i = 1; i < slots.length; i++) {
      expect(slots[i].primaryEngineerId).toBe(slots[i - 1].secondaryEngineerId);
    }
  });

  it("falls back off the continuity rule when the incoming primary has a PTO conflict", async () => {
    const { scheduling, ptoRepo, team, engineers } = await setupTeam(3, 7);
    const from = new Date("2026-01-01T00:00:00.000Z");
    const slots = await scheduling.generateSchedule(team.id, 14, from);

    const firstSecondary = slots[0].secondaryEngineerId;
    // Put the would-be-promoted secondary on PTO for the second slot's window.
    await ptoRepo.create({
      engineerId: firstSecondary,
      startDate: slots[1].startDate,
      endDate: slots[1].endDate,
      status: "approved",
    });

    const regenerated = await scheduling.generateSchedule(team.id, 14, from);
    expect(regenerated[1].primaryEngineerId).not.toBe(firstSecondary);
    void engineers;
  });

  it("throws when fewer than 2 team members are available", async () => {
    const { scheduling, team } = await setupTeam(1, 7);
    await expect(scheduling.generateSchedule(team.id, 7, new Date())).rejects.toThrow(/at least 2 members/);
  });

  it("throws when the team does not exist", async () => {
    const { scheduling } = await setupTeam(2, 7);
    await expect(scheduling.generateSchedule("does-not-exist", 7, new Date())).rejects.toThrow(/Team not found/);
  });
});

describe("SchedulingService.getScheduleForEngineer", () => {
  it("returns shifts across every team the engineer belongs to, tagged with role, sorted chronologically", async () => {
    const store = new InMemoryStore();
    const teamRepo = new InMemoryTeamRepository(store);
    const engineerRepo = new InMemoryEngineerRepository(store);
    const rotationRepo = new InMemoryRotationRepository(store);
    const ptoRepo = new InMemoryPTORepository(store);
    const scheduling = new SchedulingService(rotationRepo, ptoRepo, teamRepo, engineerRepo);

    const teamA = await teamRepo.create({ name: "Team A", rotationConfig: { shiftLengthDays: 7, timezone: "UTC" } });
    const teamB = await teamRepo.create({ name: "Team B", rotationConfig: { shiftLengthDays: 7, timezone: "UTC" } });

    const shared = await engineerRepo.create({ name: "Shared", email: "shared@x.com" });
    await teamRepo.addMember(teamA.id, shared.id);
    await engineerRepo.addTeam(shared.id, teamA.id);
    await teamRepo.addMember(teamB.id, shared.id);
    await engineerRepo.addTeam(shared.id, teamB.id);

    for (let i = 0; i < 2; i++) {
      const engA = await engineerRepo.create({ name: `A${i}`, email: `a${i}@x.com` });
      await teamRepo.addMember(teamA.id, engA.id);
      const engB = await engineerRepo.create({ name: `B${i}`, email: `b${i}@x.com` });
      await teamRepo.addMember(teamB.id, engB.id);
    }

    const from = new Date("2026-01-01T00:00:00.000Z");
    await scheduling.generateSchedule(teamA.id, 21, from);
    await scheduling.generateSchedule(teamB.id, 21, from);

    const entries = await scheduling.getScheduleForEngineer(shared.id);

    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some((e) => e.teamId === teamA.id)).toBe(true);
    expect(entries.some((e) => e.teamId === teamB.id)).toBe(true);
    for (const entry of entries) {
      const onSlotAsRole = entry.role === "primary" ? entry.primaryEngineerId : entry.secondaryEngineerId;
      expect(onSlotAsRole).toBe(shared.id);
    }
    const times = entries.map((e) => e.startDate.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("respects the optional date range", async () => {
    const { scheduling, team, engineers } = await setupTeam(3, 7);
    const from = new Date("2026-01-01T00:00:00.000Z");
    await scheduling.generateSchedule(team.id, 70, from);

    const windowed = await scheduling.getScheduleForEngineer(engineers[0].id, {
      startDate: from,
      endDate: new Date("2026-01-08T00:00:00.000Z"),
    });
    for (const entry of windowed) {
      expect(entry.startDate.getTime()).toBeLessThan(new Date("2026-01-08T00:00:00.000Z").getTime());
    }
  });

  it("throws when the engineer does not exist", async () => {
    const { scheduling } = await setupTeam(2, 7);
    await expect(scheduling.getScheduleForEngineer("does-not-exist")).rejects.toThrow(/Engineer not found/);
  });
});
