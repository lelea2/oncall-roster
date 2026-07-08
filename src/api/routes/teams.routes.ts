import { Router } from "express";
import { NotFoundError } from "../../errors.js";
import type { AppContext } from "../context.js";
import { addMemberSchema, newTeamSchema } from "../schemas.js";
import { validateBody } from "../validate.js";

export function teamsRouter(context: AppContext): Router {
  const router = Router();
  const { teamService } = context;

  router.post("/", validateBody(newTeamSchema), async (req, res, next) => {
    try {
      const team = await teamService.createTeam(req.body);
      res.status(201).json(team);
    } catch (err) {
      next(err);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      const query = typeof req.query.query === "string" ? req.query.query : undefined;
      const teams = query ? await teamService.searchTeams(query) : await teamService.listTeams();
      res.json(teams);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const team = await teamService.getTeam(req.params.id);
      if (!team) {
        throw new NotFoundError(`Team not found: ${req.params.id}`);
      }
      res.json(team);
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/members", validateBody(addMemberSchema), async (req, res, next) => {
    try {
      const team = await teamService.addMember(String(req.params.id), req.body.engineerId);
      res.status(200).json(team);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
