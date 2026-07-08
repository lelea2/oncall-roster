import { Router } from "express";
import { NotFoundError } from "../../errors.js";
import type { AppContext } from "../context.js";
import { generateScheduleSchema } from "../schemas.js";
import { validateBody } from "../validate.js";

export function oncallRouter(context: AppContext): Router {
  const router = Router();
  const { schedulingService } = context;

  router.get("/:teamId/oncall/current", async (req, res, next) => {
    try {
      const atDate = typeof req.query.at === "string" ? new Date(req.query.at) : new Date();
      const slot = await schedulingService.getCurrentSlot(req.params.teamId, atDate);
      if (!slot) {
        throw new NotFoundError(`No current oncall slot for team: ${req.params.teamId}`);
      }
      res.json(slot);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:teamId/oncall/schedule", async (req, res, next) => {
    try {
      const { from, to } = req.query;
      const range =
        typeof from === "string" && typeof to === "string"
          ? { startDate: new Date(from), endDate: new Date(to) }
          : undefined;
      const slots = await schedulingService.getSchedule(req.params.teamId, range);
      res.json(slots);
    } catch (err) {
      next(err);
    }
  });

  router.post("/:teamId/oncall/generate", validateBody(generateScheduleSchema), async (req, res, next) => {
    try {
      const horizonDays = req.body.horizonDays ?? 90;
      const from = req.body.from ?? new Date();
      const slots = await schedulingService.generateSchedule(String(req.params.teamId), horizonDays, from);
      res.status(201).json(slots);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
