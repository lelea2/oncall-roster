import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { BadRequestError, NotFoundError } from "../errors.js";
import type { AppContext } from "./context.js";
import { engineersRouter } from "./routes/engineers.routes.js";
import { oncallRouter } from "./routes/oncall.routes.js";
import { ptoRouter } from "./routes/pto.routes.js";
import { swapRouter } from "./routes/swap.routes.js";
import { teamsRouter } from "./routes/teams.routes.js";

export function createServer(context: AppContext): Express {
  const app = express();
  // Permissive by default for local dev, since the web/ UI runs on a
  // different port; set CORS_ORIGIN to lock it down for other environments.
  app.use(cors({ origin: process.env.CORS_ORIGIN ?? "*" }));
  app.use(express.json());

  app.use("/teams", teamsRouter(context));
  app.use("/teams", oncallRouter(context));
  app.use("/engineers", engineersRouter(context));
  app.use(ptoRouter(context));
  app.use(swapRouter(context));

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof NotFoundError) {
      res.status(404).json({ error: { message: err.message, code: "NOT_FOUND" } });
      return;
    }
    if (err instanceof BadRequestError || err instanceof SyntaxError) {
      res.status(400).json({ error: { message: err.message, code: "BAD_REQUEST" } });
      return;
    }
    console.error(err);
    res.status(500).json({ error: { message: "Internal server error", code: "INTERNAL_ERROR" } });
  });

  return app;
}
