import { Router } from "express";
import { NotFoundError } from "../../errors.js";
import type { AppContext } from "../context.js";
import { newEngineerSchema } from "../schemas.js";
import { validateBody } from "../validate.js";

export function engineersRouter(context: AppContext): Router {
  const router = Router();
  const { engineerService, schedulingService } = context;

  router.post("/", validateBody(newEngineerSchema), async (req, res, next) => {
    try {
      const engineer = await engineerService.createEngineer(req.body);
      res.status(201).json(engineer);
    } catch (err) {
      next(err);
    }
  });

  router.get("/", async (_req, res, next) => {
    try {
      const engineers = await engineerService.listEngineers();
      res.json(engineers);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const engineer = await engineerService.getEngineer(req.params.id);
      if (!engineer) {
        throw new NotFoundError(`Engineer not found: ${req.params.id}`);
      }
      res.json(engineer);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id/oncall/schedule", async (req, res, next) => {
    try {
      const { from, to } = req.query;
      const range =
        typeof from === "string" && typeof to === "string"
          ? { startDate: new Date(from), endDate: new Date(to) }
          : undefined;
      const schedule = await schedulingService.getScheduleForEngineer(String(req.params.id), range);
      res.json(schedule);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
