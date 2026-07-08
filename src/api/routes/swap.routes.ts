import { Router } from "express";
import type { AppContext } from "../context.js";
import { newSwapRequestSchema } from "../schemas.js";
import { validateBody } from "../validate.js";

export function swapRouter(context: AppContext): Router {
  const router = Router();
  const { swapService } = context;

  router.get("/pto/:id/swap-suggestions", async (req, res, next) => {
    try {
      const suggestions = await swapService.getSuggestions(req.params.id);
      res.json(suggestions);
    } catch (err) {
      next(err);
    }
  });

  router.post("/swap-requests", validateBody(newSwapRequestSchema), async (req, res, next) => {
    try {
      const swapRequest = await swapService.createSwapRequest(req.body);
      res.status(201).json(swapRequest);
    } catch (err) {
      next(err);
    }
  });

  router.post("/swap-requests/:id/accept", async (req, res, next) => {
    try {
      const slot = await swapService.acceptSwap(req.params.id);
      res.json(slot);
    } catch (err) {
      next(err);
    }
  });

  router.post("/swap-requests/:id/reject", async (req, res, next) => {
    try {
      const swapRequest = await swapService.rejectSwap(req.params.id);
      res.json(swapRequest);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
