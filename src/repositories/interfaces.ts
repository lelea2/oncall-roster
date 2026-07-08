import type {
  DateRange,
  Engineer,
  ID,
  NewEngineer,
  NewPTO,
  NewSwapRequest,
  NewTeam,
  PTO,
  RotationSlot,
  SwapRequest,
  SwapStatus,
  Team,
} from "../domain/types.js";

export interface TeamRepository {
  create(team: NewTeam): Promise<Team>;
  getById(id: ID): Promise<Team | null>;
  search(query: string): Promise<Team[]>;
  addMember(teamId: ID, engineerId: ID): Promise<void>;
  list(): Promise<Team[]>;
}

export interface EngineerRepository {
  create(engineer: NewEngineer): Promise<Engineer>;
  getById(id: ID): Promise<Engineer | null>;
  list(): Promise<Engineer[]>;
  addTeam(engineerId: ID, teamId: ID): Promise<void>;
}

export interface RotationRepository {
  getSlotsForTeam(teamId: ID, range?: DateRange): Promise<RotationSlot[]>;
  getCurrentSlot(teamId: ID, atDate: Date): Promise<RotationSlot | null>;
  saveSlots(teamId: ID, slots: RotationSlot[]): Promise<void>;
  updateSlot(slotId: ID, patch: Partial<RotationSlot>): Promise<RotationSlot>;
  getSlotById(slotId: ID): Promise<RotationSlot | null>;
}

export interface PTORepository {
  create(pto: NewPTO): Promise<PTO>;
  getById(id: ID): Promise<PTO | null>;
  getForEngineer(engineerId: ID): Promise<PTO[]>;
  overlapping(engineerId: ID, range: DateRange): Promise<PTO[]>;
}

export interface SwapRepository {
  create(req: NewSwapRequest): Promise<SwapRequest>;
  updateStatus(id: ID, status: SwapStatus): Promise<SwapRequest>;
  getById(id: ID): Promise<SwapRequest | null>;
}
