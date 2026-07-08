export type ID = string;

export interface DateRange {
  startDate: Date;
  endDate: Date;
}

export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  return a.startDate < b.endDate && b.startDate < a.endDate;
}

export interface RotationConfig {
  shiftLengthDays: number;
  timezone: string;
}

export interface Team {
  id: ID;
  name: string;
  description?: string;
  rotationConfig: RotationConfig;
  memberIds: ID[];
}

export interface NewTeam {
  name: string;
  description?: string;
  rotationConfig?: Partial<RotationConfig>;
}

export interface Engineer {
  id: ID;
  name: string;
  email: string;
  teamIds: ID[];
}

export interface NewEngineer {
  name: string;
  email: string;
}

export interface RotationSlot {
  id: ID;
  teamId: ID;
  startDate: Date;
  endDate: Date;
  primaryEngineerId: ID;
  secondaryEngineerId: ID;
}

export type NewRotationSlot = Omit<RotationSlot, "id">;

export type PTOStatus = "pending" | "approved";

export interface PTO {
  id: ID;
  engineerId: ID;
  startDate: Date;
  endDate: Date;
  status: PTOStatus;
}

export interface NewPTO {
  engineerId: ID;
  startDate: Date;
  endDate: Date;
  status?: PTOStatus;
}

export type SwapStatus = "proposed" | "accepted" | "rejected" | "applied";

export interface SwapRequest {
  id: ID;
  teamId: ID;
  rotationSlotId: ID;
  requestingEngineerId: ID;
  reason: string;
  candidateEngineerId: ID;
  status: SwapStatus;
}

export type NewSwapRequest = Omit<SwapRequest, "id" | "status"> & {
  status?: SwapStatus;
};
