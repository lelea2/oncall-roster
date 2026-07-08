import type { DateRange, NewPTO, PTO, RotationSlot } from "../domain/types.js";
import { NotFoundError } from "../errors.js";
import type { EngineerRepository, PTORepository, RotationRepository } from "../repositories/interfaces.js";

export interface PTORegistrationResult {
  pto: PTO;
  conflictingSlots: RotationSlot[];
}

export class PTOService {
  constructor(
    private readonly ptoRepo: PTORepository,
    private readonly engineerRepo: EngineerRepository,
    private readonly rotationRepo: RotationRepository,
  ) {}

  /**
   * Registers PTO for an engineer, then checks every team they belong to
   * for rotation slots where they're primary/secondary and the slot
   * overlaps the PTO range (§ conflict detection). Conflicts are returned
   * (not thrown) so the caller can decide whether to fetch swap
   * suggestions next.
   */
  async registerPTO(input: NewPTO): Promise<PTORegistrationResult> {
    const engineer = await this.engineerRepo.getById(input.engineerId);
    if (!engineer) {
      throw new NotFoundError(`Engineer not found: ${input.engineerId}`);
    }

    const pto = await this.ptoRepo.create(input);
    const range: DateRange = { startDate: pto.startDate, endDate: pto.endDate };

    const conflictingSlots: RotationSlot[] = [];
    for (const teamId of engineer.teamIds) {
      const slots = await this.rotationRepo.getSlotsForTeam(teamId, range);
      for (const slot of slots) {
        if (slot.primaryEngineerId === engineer.id || slot.secondaryEngineerId === engineer.id) {
          conflictingSlots.push(slot);
        }
      }
    }
    conflictingSlots.sort((a, b) => a.startDate.getTime() - b.startDate.getTime());

    return { pto, conflictingSlots };
  }

  async getPTOForEngineer(engineerId: string): Promise<PTO[]> {
    return this.ptoRepo.getForEngineer(engineerId);
  }

  async getPTOById(id: string): Promise<PTO | null> {
    return this.ptoRepo.getById(id);
  }
}
