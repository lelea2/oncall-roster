import type { Engineer, PTO, RotationSlot, SwapRequest, Team } from "../../domain/types.js";

export class InMemoryStore {
  readonly teams = new Map<string, Team>();
  readonly engineers = new Map<string, Engineer>();
  readonly rotationSlots = new Map<string, RotationSlot>();
  readonly ptos = new Map<string, PTO>();
  readonly swapRequests = new Map<string, SwapRequest>();

  reset(): void {
    this.teams.clear();
    this.engineers.clear();
    this.rotationSlots.clear();
    this.ptos.clear();
    this.swapRequests.clear();
  }
}
