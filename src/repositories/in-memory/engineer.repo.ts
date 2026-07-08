import { randomUUID } from "node:crypto";
import type { Engineer, NewEngineer } from "../../domain/types.js";
import { NotFoundError } from "../../errors.js";
import type { EngineerRepository } from "../interfaces.js";
import type { InMemoryStore } from "./store.js";

export class InMemoryEngineerRepository implements EngineerRepository {
  constructor(private readonly store: InMemoryStore) {}

  async create(engineer: NewEngineer): Promise<Engineer> {
    const created: Engineer = {
      id: randomUUID(),
      name: engineer.name,
      email: engineer.email,
      teamIds: [],
    };
    this.store.engineers.set(created.id, created);
    return created;
  }

  async getById(id: string): Promise<Engineer | null> {
    return this.store.engineers.get(id) ?? null;
  }

  async list(): Promise<Engineer[]> {
    return [...this.store.engineers.values()];
  }

  async addTeam(engineerId: string, teamId: string): Promise<void> {
    const engineer = this.store.engineers.get(engineerId);
    if (!engineer) {
      throw new NotFoundError(`Engineer not found: ${engineerId}`);
    }
    if (!engineer.teamIds.includes(teamId)) {
      engineer.teamIds.push(teamId);
    }
  }
}
