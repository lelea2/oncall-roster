import { randomUUID } from "node:crypto";
import type { NewTeam, Team } from "../../domain/types.js";
import { NotFoundError } from "../../errors.js";
import type { TeamRepository } from "../interfaces.js";
import type { InMemoryStore } from "./store.js";

const DEFAULT_SHIFT_LENGTH_DAYS = 7;
const DEFAULT_TIMEZONE = "UTC";

export class InMemoryTeamRepository implements TeamRepository {
  constructor(private readonly store: InMemoryStore) {}

  async create(team: NewTeam): Promise<Team> {
    const created: Team = {
      id: randomUUID(),
      name: team.name,
      description: team.description,
      rotationConfig: {
        shiftLengthDays: team.rotationConfig?.shiftLengthDays ?? DEFAULT_SHIFT_LENGTH_DAYS,
        timezone: team.rotationConfig?.timezone ?? DEFAULT_TIMEZONE,
      },
      memberIds: [],
    };
    this.store.teams.set(created.id, created);
    return created;
  }

  async getById(id: string): Promise<Team | null> {
    return this.store.teams.get(id) ?? null;
  }

  async search(query: string): Promise<Team[]> {
    const needle = query.toLowerCase();
    return [...this.store.teams.values()].filter((team) =>
      team.name.toLowerCase().includes(needle),
    );
  }

  async addMember(teamId: string, engineerId: string): Promise<void> {
    const team = this.store.teams.get(teamId);
    if (!team) {
      throw new NotFoundError(`Team not found: ${teamId}`);
    }
    if (!team.memberIds.includes(engineerId)) {
      team.memberIds.push(engineerId);
    }
  }

  async list(): Promise<Team[]> {
    return [...this.store.teams.values()];
  }
}
