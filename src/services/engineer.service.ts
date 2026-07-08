import type { Engineer, NewEngineer } from "../domain/types.js";
import type { EngineerRepository } from "../repositories/interfaces.js";

export class EngineerService {
  constructor(private readonly engineerRepo: EngineerRepository) {}

  async createEngineer(input: NewEngineer): Promise<Engineer> {
    return this.engineerRepo.create(input);
  }

  async getEngineer(id: string): Promise<Engineer | null> {
    return this.engineerRepo.getById(id);
  }

  async listEngineers(): Promise<Engineer[]> {
    return this.engineerRepo.list();
  }
}
