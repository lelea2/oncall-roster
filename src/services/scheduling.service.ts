import { randomUUID } from "node:crypto";
import type { DateRange, RotationSlot, Team } from "../domain/types.js";
import { NotFoundError, BadRequestError } from "../errors.js";
import type {
  EngineerRepository,
  PTORepository,
  RotationRepository,
  TeamRepository,
} from "../repositories/interfaces.js";

const TRAILING_LOAD_WINDOW_DAYS = 182; // ~6 months
const DAY_MS = 24 * 60 * 60 * 1000;

interface LoadEntry {
  load: number;
  lastOncallEnd: number; // epoch ms; -Infinity means never assigned
}

export interface EngineerScheduleEntry extends RotationSlot {
  role: "primary" | "secondary";
}

export class SchedulingService {
  constructor(
    private readonly rotationRepo: RotationRepository,
    private readonly ptoRepo: PTORepository,
    private readonly teamRepo: TeamRepository,
    private readonly engineerRepo: EngineerRepository,
  ) {}

  /**
   * Generates `horizonDays` worth of rotation slots for a team, fairly
   * balancing load (§6.1) while applying the primary<-secondary
   * continuity rule (§6.3): each slot's primary is the previous slot's
   * secondary, unless that engineer has a PTO conflict for the new slot.
   */
  async generateSchedule(teamId: string, horizonDays: number, from: Date = new Date()): Promise<RotationSlot[]> {
    const team = await this.teamRepo.getById(teamId);
    if (!team) {
      throw new NotFoundError(`Team not found: ${teamId}`);
    }
    if (team.memberIds.length < 2) {
      throw new BadRequestError(`Team ${teamId} needs at least 2 members to schedule primary + secondary oncall`);
    }

    const shiftLengthDays = team.rotationConfig.shiftLengthDays;
    const slotCount = Math.ceil(horizonDays / shiftLengthDays);
    const load = await this.computeInitialLoad(team, from);

    const newSlots: RotationSlot[] = [];
    let previousSecondary: string | null = null;

    for (let i = 0; i < slotCount; i++) {
      const startDate = new Date(from.getTime() + i * shiftLengthDays * DAY_MS);
      const endDate = new Date(startDate.getTime() + shiftLengthDays * DAY_MS);
      const range: DateRange = { startDate, endDate };

      const eligible = await this.eligibleEngineers(team.memberIds, range);
      if (eligible.length < 2) {
        throw new BadRequestError(
          `Cannot generate schedule for team ${teamId}: fewer than 2 eligible engineers for slot starting ${startDate.toISOString()}`,
        );
      }

      const primaryId =
        previousSecondary && eligible.includes(previousSecondary)
          ? previousSecondary
          : this.pickLowestLoad(eligible, load);

      const secondaryId = this.pickLowestLoad(
        eligible.filter((id) => id !== primaryId),
        load,
      );

      load.get(primaryId)!.load += shiftLengthDays;
      load.get(primaryId)!.lastOncallEnd = endDate.getTime();
      load.get(secondaryId)!.load += shiftLengthDays;
      load.get(secondaryId)!.lastOncallEnd = endDate.getTime();

      newSlots.push({
        id: randomUUID(),
        teamId,
        startDate,
        endDate,
        primaryEngineerId: primaryId,
        secondaryEngineerId: secondaryId,
      });

      previousSecondary = secondaryId;
    }

    await this.rotationRepo.saveSlots(teamId, newSlots);
    return newSlots;
  }

  async getCurrentSlot(teamId: string, atDate: Date = new Date()): Promise<RotationSlot | null> {
    return this.rotationRepo.getCurrentSlot(teamId, atDate);
  }

  async getSchedule(teamId: string, range?: DateRange): Promise<RotationSlot[]> {
    return this.rotationRepo.getSlotsForTeam(teamId, range);
  }

  /**
   * An engineer's oncall shifts across every team they belong to, each
   * tagged with the role they hold on that slot. Mirrors the multi-team
   * fan-out pattern used by PTOService.registerPTO's conflict search.
   */
  async getScheduleForEngineer(engineerId: string, range?: DateRange): Promise<EngineerScheduleEntry[]> {
    const engineer = await this.engineerRepo.getById(engineerId);
    if (!engineer) {
      throw new NotFoundError(`Engineer not found: ${engineerId}`);
    }

    const entries: EngineerScheduleEntry[] = [];
    for (const teamId of engineer.teamIds) {
      const slots = await this.rotationRepo.getSlotsForTeam(teamId, range);
      for (const slot of slots) {
        if (slot.primaryEngineerId === engineerId) {
          entries.push({ ...slot, role: "primary" });
        } else if (slot.secondaryEngineerId === engineerId) {
          entries.push({ ...slot, role: "secondary" });
        }
      }
    }

    entries.sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
    return entries;
  }

  private async computeInitialLoad(team: Team, from: Date): Promise<Map<string, LoadEntry>> {
    const windowStart = new Date(from.getTime() - TRAILING_LOAD_WINDOW_DAYS * DAY_MS);
    const existingSlots = await this.rotationRepo.getSlotsForTeam(team.id, {
      startDate: windowStart,
      endDate: from,
    });

    const load = new Map<string, LoadEntry>();
    for (const id of team.memberIds) {
      load.set(id, { load: 0, lastOncallEnd: -Infinity });
    }

    for (const slot of existingSlots) {
      const shiftDays = (slot.endDate.getTime() - slot.startDate.getTime()) / DAY_MS;
      for (const engineerId of [slot.primaryEngineerId, slot.secondaryEngineerId]) {
        const entry = load.get(engineerId);
        if (!entry) continue; // no longer a team member
        entry.load += shiftDays;
        entry.lastOncallEnd = Math.max(entry.lastOncallEnd, slot.endDate.getTime());
      }
    }

    return load;
  }

  private async eligibleEngineers(memberIds: string[], range: DateRange): Promise<string[]> {
    const results = await Promise.all(
      memberIds.map(async (id) => ((await this.ptoRepo.overlapping(id, range)).length === 0 ? id : null)),
    );
    return results.filter((id): id is string => id !== null);
  }

  private pickLowestLoad(candidateIds: string[], load: Map<string, LoadEntry>): string {
    return [...candidateIds].sort((a, b) => {
      const la = load.get(a)!;
      const lb = load.get(b)!;
      if (la.load !== lb.load) return la.load - lb.load;
      if (la.lastOncallEnd !== lb.lastOncallEnd) return la.lastOncallEnd - lb.lastOncallEnd;
      return a.localeCompare(b);
    })[0];
  }
}
