import { InMemoryEngineerRepository } from "../repositories/in-memory/engineer.repo.js";
import { InMemoryPTORepository } from "../repositories/in-memory/pto.repo.js";
import { InMemoryRotationRepository } from "../repositories/in-memory/rotation.repo.js";
import { InMemoryStore } from "../repositories/in-memory/store.js";
import { InMemorySwapRepository } from "../repositories/in-memory/swap.repo.js";
import { InMemoryTeamRepository } from "../repositories/in-memory/team.repo.js";
import { EngineerService } from "../services/engineer.service.js";
import { PTOService } from "../services/pto.service.js";
import { SchedulingService } from "../services/scheduling.service.js";
import { SwapService } from "../services/swap.service.js";
import { TeamService } from "../services/team.service.js";

export interface AppContext {
  store: InMemoryStore;
  teamService: TeamService;
  engineerService: EngineerService;
  schedulingService: SchedulingService;
  ptoService: PTOService;
  swapService: SwapService;
}

export function createInMemoryContext(): AppContext {
  const store = new InMemoryStore();

  const teamRepo = new InMemoryTeamRepository(store);
  const engineerRepo = new InMemoryEngineerRepository(store);
  const rotationRepo = new InMemoryRotationRepository(store);
  const ptoRepo = new InMemoryPTORepository(store);
  const swapRepo = new InMemorySwapRepository(store);

  const teamService = new TeamService(teamRepo, engineerRepo);
  const engineerService = new EngineerService(engineerRepo);
  const schedulingService = new SchedulingService(rotationRepo, ptoRepo, teamRepo, engineerRepo);
  const ptoService = new PTOService(ptoRepo, engineerRepo, rotationRepo);
  const swapService = new SwapService(swapRepo, rotationRepo, ptoRepo, teamRepo, engineerRepo);

  return { store, teamService, engineerService, schedulingService, ptoService, swapService };
}
