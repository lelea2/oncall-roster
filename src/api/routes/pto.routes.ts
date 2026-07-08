import { Router } from "express";
import type { AppContext } from "../context.js";
import { newPTOSchema } from "../schemas.js";
import { validateBody } from "../validate.js";

export function ptoRouter(context: AppContext): Router {
  const router = Router();
  const { ptoService } = context;

  router.post("/pto", validateBody(newPTOSchema), async (req, res, next) => {
    try {
      const result = await ptoService.registerPTO(req.body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/engineers/:id/pto", async (req, res, next) => {
    try {
      const ptos = await ptoService.getPTOForEngineer(req.params.id);
      res.json(ptos);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
