import { NotFoundError } from "../errors.js";
import type { NewTeam, Team } from "../domain/types.js";
import type { EngineerRepository, TeamRepository } from "../repositories/interfaces.js";

export class TeamService {
  constructor(
    private readonly teamRepo: TeamRepository,
    private readonly engineerRepo: EngineerRepository,
  ) {}

  async createTeam(input: NewTeam): Promise<Team> {
    return this.teamRepo.create(input);
  }

  async getTeam(id: string): Promise<Team | null> {
    return this.teamRepo.getById(id);
  }

  async searchTeams(query: string): Promise<Team[]> {
    return this.teamRepo.search(query);
  }

  async listTeams(): Promise<Team[]> {
    return this.teamRepo.list();
  }

  async addMember(teamId: string, engineerId: string): Promise<Team> {
    const team = await this.teamRepo.getById(teamId);
    if (!team) {
      throw new NotFoundError(`Team not found: ${teamId}`);
    }
    const engineer = await this.engineerRepo.getById(engineerId);
    if (!engineer) {
      throw new NotFoundError(`Engineer not found: ${engineerId}`);
    }
    await this.teamRepo.addMember(teamId, engineerId);
    await this.engineerRepo.addTeam(engineerId, teamId);
    return (await this.teamRepo.getById(teamId))!;
  }
}
