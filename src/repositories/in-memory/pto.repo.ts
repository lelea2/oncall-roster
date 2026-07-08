import { randomUUID } from "node:crypto";
import { DateRange, NewPTO, PTO, rangesOverlap } from "../../domain/types.js";
import type { PTORepository } from "../interfaces.js";
import type { InMemoryStore } from "./store.js";

export class InMemoryPTORepository implements PTORepository {
  constructor(private readonly store: InMemoryStore) {}

  async create(pto: NewPTO): Promise<PTO> {
    const created: PTO = {
      id: randomUUID(),
      engineerId: pto.engineerId,
      startDate: pto.startDate,
      endDate: pto.endDate,
      status: pto.status ?? "approved",
    };
    this.store.ptos.set(created.id, created);
    return created;
  }

  async getById(id: string): Promise<PTO | null> {
    return this.store.ptos.get(id) ?? null;
  }

  async getForEngineer(engineerId: string): Promise<PTO[]> {
    return [...this.store.ptos.values()].filter((pto) => pto.engineerId === engineerId);
  }

  async overlapping(engineerId: string, range: DateRange): Promise<PTO[]> {
    return [...this.store.ptos.values()].filter(
      (pto) => pto.engineerId === engineerId && rangesOverlap(pto, range),
    );
  }
}
