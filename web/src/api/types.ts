export interface RotationConfig {
  shiftLengthDays: number;
  timezone: string;
}

export interface Team {
  id: string;
  name: string;
  description?: string;
  rotationConfig: RotationConfig;
  memberIds: string[];
}

export interface Engineer {
  id: string;
  name: string;
  email: string;
  teamIds: string[];
}

export interface RotationSlot {
  id: string;
  teamId: string;
  startDate: string;
  endDate: string;
  primaryEngineerId: string;
  secondaryEngineerId: string;
}

export type ShiftRole = "primary" | "secondary";

export interface EngineerScheduleEntry extends RotationSlot {
  role: ShiftRole;
}

export type PTOStatus = "pending" | "approved";

export interface PTO {
  id: string;
  engineerId: string;
  startDate: string;
  endDate: string;
  status: PTOStatus;
}

export interface PTORegistrationResult {
  pto: PTO;
  conflictingSlots: RotationSlot[];
}

export interface NewPTOInput {
  engineerId: string;
  startDate: string;
  endDate: string;
  status?: PTOStatus;
}

export interface SwapSuggestion {
  candidateEngineerId: string;
  nextOncallDate: string | null;
  trailingLoadDays: number;
}

export type SwapStatus = "proposed" | "accepted" | "rejected" | "applied";

export interface SwapRequest {
  id: string;
  teamId: string;
  rotationSlotId: string;
  requestingEngineerId: string;
  reason: string;
  candidateEngineerId: string;
  status: SwapStatus;
}

export interface NewSwapRequestInput {
  teamId: string;
  rotationSlotId: string;
  requestingEngineerId: string;
  reason: string;
  candidateEngineerId: string;
}
