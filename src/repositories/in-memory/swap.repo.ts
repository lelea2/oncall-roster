import { randomUUID } from "node:crypto";
import { NewSwapRequest, SwapRequest, SwapStatus } from "../../domain/types.js";
import { NotFoundError } from "../../errors.js";
import type { SwapRepository } from "../interfaces.js";
import type { InMemoryStore } from "./store.js";

export class InMemorySwapRepository implements SwapRepository {
  constructor(private readonly store: InMemoryStore) {}

  async create(req: NewSwapRequest): Promise<SwapRequest> {
    const created: SwapRequest = {
      id: randomUUID(),
      teamId: req.teamId,
      rotationSlotId: req.rotationSlotId,
      requestingEngineerId: req.requestingEngineerId,
      reason: req.reason,
      candidateEngineerId: req.candidateEngineerId,
      status: req.status ?? "proposed",
    };
    this.store.swapRequests.set(created.id, created);
    return created;
  }

  async updateStatus(id: string, status: SwapStatus): Promise<SwapRequest> {
    const existing = this.store.swapRequests.get(id);
    if (!existing) {
      throw new NotFoundError(`Swap request not found: ${id}`);
    }
    const updated = { ...existing, status };
    this.store.swapRequests.set(id, updated);
    return updated;
  }

  async getById(id: string): Promise<SwapRequest | null> {
    return this.store.swapRequests.get(id) ?? null;
  }
}
