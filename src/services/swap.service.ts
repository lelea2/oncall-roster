import type { DateRange, NewSwapRequest, RotationSlot, SwapRequest } from "../domain/types.js";
import { BadRequestError, NotFoundError } from "../errors.js";
import type {
  EngineerRepository,
  PTORepository,
  RotationRepository,
  SwapRepository,
  TeamRepository,
} from "../repositories/interfaces.js";

const TRAILING_LOAD_WINDOW_DAYS = 182; // ~6 months, mirrors SchedulingService
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SwapSuggestion {
  candidateEngineerId: string;
  /** The candidate's next scheduled oncall slot after the requester's PTO ends, or null if none is scheduled yet. */
  nextOncallDate: Date | null;
  /** Trailing ~6-month oncall load, used only as a tie-breaker (§6.2 step 5). */
  trailingLoadDays: number;
}

export class SwapService {
  constructor(
    private readonly swapRepo: SwapRepository,
    private readonly rotationRepo: RotationRepository,
    private readonly ptoRepo: PTORepository,
    private readonly teamRepo: TeamRepository,
    private readonly engineerRepo: EngineerRepository,
  ) {}

  /**
   * Ranks up to 5 swap candidates for the earliest rotation slot that
   * conflicts with the given PTO (§6.2). Returns an empty list if the PTO
   * doesn't actually conflict with any assigned slot.
   */
  async getSuggestions(ptoId: string): Promise<SwapSuggestion[]> {
    const pto = await this.ptoRepo.getById(ptoId);
    if (!pto) {
      throw new NotFoundError(`PTO not found: ${ptoId}`);
    }
    const engineer = await this.engineerRepo.getById(pto.engineerId);
    if (!engineer) {
      throw new NotFoundError(`Engineer not found: ${pto.engineerId}`);
    }

    const conflictingSlot = await this.findEarliestConflictingSlot(engineer.id, engineer.teamIds, {
      startDate: pto.startDate,
      endDate: pto.endDate,
    });
    if (!conflictingSlot) {
      return [];
    }

    const team = await this.teamRepo.getById(conflictingSlot.teamId);
    if (!team) {
      throw new NotFoundError(`Team not found: ${conflictingSlot.teamId}`);
    }

    // Exclude the requester and whoever already holds the other role on this
    // slot — swapping in the existing co-assignee would leave them assigned
    // to both primary and secondary at once.
    const alreadyOnSlot = new Set([conflictingSlot.primaryEngineerId, conflictingSlot.secondaryEngineerId]);
    const candidateIds = team.memberIds.filter((id) => !alreadyOnSlot.has(id));
    const slotRange: DateRange = { startDate: conflictingSlot.startDate, endDate: conflictingSlot.endDate };
    const eligibleCandidates: string[] = [];
    for (const candidateId of candidateIds) {
      const conflicts = await this.ptoRepo.overlapping(candidateId, slotRange);
      if (conflicts.length === 0) {
        eligibleCandidates.push(candidateId);
      }
    }

    const suggestions: SwapSuggestion[] = [];
    for (const candidateId of eligibleCandidates) {
      const nextOncallDate = await this.findNextOncallDate(team.id, candidateId, pto.endDate);
      const trailingLoadDays = await this.computeTrailingLoad(team.id, candidateId, pto.startDate);
      suggestions.push({ candidateEngineerId: candidateId, nextOncallDate, trailingLoadDays });
    }

    suggestions.sort((a, b) => {
      const aTime = a.nextOncallDate ? a.nextOncallDate.getTime() : Infinity;
      const bTime = b.nextOncallDate ? b.nextOncallDate.getTime() : Infinity;
      if (aTime !== bTime) return aTime - bTime;
      if (a.trailingLoadDays !== b.trailingLoadDays) return a.trailingLoadDays - b.trailingLoadDays;
      return a.candidateEngineerId.localeCompare(b.candidateEngineerId);
    });

    return suggestions.slice(0, 5);
  }

  async createSwapRequest(input: NewSwapRequest): Promise<SwapRequest> {
    const slot = await this.rotationRepo.getSlotById(input.rotationSlotId);
    if (!slot) {
      throw new NotFoundError(`Rotation slot not found: ${input.rotationSlotId}`);
    }
    if (slot.primaryEngineerId !== input.requestingEngineerId && slot.secondaryEngineerId !== input.requestingEngineerId) {
      throw new BadRequestError(
        `Engineer ${input.requestingEngineerId} is not assigned to slot ${input.rotationSlotId}`,
      );
    }
    if (slot.primaryEngineerId === input.candidateEngineerId || slot.secondaryEngineerId === input.candidateEngineerId) {
      throw new BadRequestError(
        `Engineer ${input.candidateEngineerId} is already assigned to slot ${input.rotationSlotId}`,
      );
    }
    const candidate = await this.engineerRepo.getById(input.candidateEngineerId);
    if (!candidate) {
      throw new NotFoundError(`Engineer not found: ${input.candidateEngineerId}`);
    }
    return this.swapRepo.create(input);
  }

  /**
   * Applies a proposed swap: puts the candidate into the requester's role
   * (primary or secondary) on the slot, marks the request applied, and
   * re-applies the §6.3 continuity rule to the following slot if the
   * requester was the secondary (whose promotion the next slot depends on).
   */
  async acceptSwap(id: string): Promise<RotationSlot> {
    const swap = await this.swapRepo.getById(id);
    if (!swap) {
      throw new NotFoundError(`Swap request not found: ${id}`);
    }
    if (swap.status !== "proposed") {
      throw new BadRequestError(`Swap request ${id} is not in proposed state`);
    }

    const slot = await this.rotationRepo.getSlotById(swap.rotationSlotId);
    if (!slot) {
      throw new NotFoundError(`Rotation slot not found: ${swap.rotationSlotId}`);
    }

    const isPrimary = slot.primaryEngineerId === swap.requestingEngineerId;
    const patch = isPrimary
      ? { primaryEngineerId: swap.candidateEngineerId }
      : { secondaryEngineerId: swap.candidateEngineerId };

    const updatedSlot = await this.rotationRepo.updateSlot(slot.id, patch);

    if (!isPrimary) {
      await this.propagateContinuity(slot, swap.requestingEngineerId, swap.candidateEngineerId);
    }

    await this.swapRepo.updateStatus(id, "applied");

    return updatedSlot;
  }

  async rejectSwap(id: string): Promise<SwapRequest> {
    return this.swapRepo.updateStatus(id, "rejected");
  }

  async getSwapRequestById(id: string): Promise<SwapRequest | null> {
    return this.swapRepo.getById(id);
  }

  private async propagateContinuity(slot: RotationSlot, oldSecondaryId: string, newSecondaryId: string): Promise<void> {
    const teamSlots = await this.rotationRepo.getSlotsForTeam(slot.teamId);
    const nextSlot = teamSlots.find((s) => s.startDate.getTime() === slot.endDate.getTime());
    if (nextSlot && nextSlot.primaryEngineerId === oldSecondaryId) {
      await this.rotationRepo.updateSlot(nextSlot.id, { primaryEngineerId: newSecondaryId });
    }
  }

  private async findEarliestConflictingSlot(
    engineerId: string,
    teamIds: string[],
    range: DateRange,
  ): Promise<RotationSlot | null> {
    const conflicts: RotationSlot[] = [];
    for (const teamId of teamIds) {
      const slots = await this.rotationRepo.getSlotsForTeam(teamId, range);
      for (const slot of slots) {
        if (slot.primaryEngineerId === engineerId || slot.secondaryEngineerId === engineerId) {
          conflicts.push(slot);
        }
      }
    }
    conflicts.sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
    return conflicts[0] ?? null;
  }

  private async findNextOncallDate(teamId: string, engineerId: string, after: Date): Promise<Date | null> {
    const range: DateRange = {
      startDate: after,
      endDate: new Date(after.getTime() + TRAILING_LOAD_WINDOW_DAYS * DAY_MS),
    };
    const slots = await this.rotationRepo.getSlotsForTeam(teamId, range);
    const nextSlot = slots
      .filter((s) => (s.primaryEngineerId === engineerId || s.secondaryEngineerId === engineerId) && s.startDate >= after)
      .sort((a, b) => a.startDate.getTime() - b.startDate.getTime())[0];
    return nextSlot ? nextSlot.startDate : null;
  }

  private async computeTrailingLoad(teamId: string, engineerId: string, from: Date): Promise<number> {
    const windowStart = new Date(from.getTime() - TRAILING_LOAD_WINDOW_DAYS * DAY_MS);
    const slots = await this.rotationRepo.getSlotsForTeam(teamId, { startDate: windowStart, endDate: from });
    let total = 0;
    for (const slot of slots) {
      if (slot.primaryEngineerId === engineerId || slot.secondaryEngineerId === engineerId) {
        total += (slot.endDate.getTime() - slot.startDate.getTime()) / DAY_MS;
      }
    }
    return total;
  }
}
