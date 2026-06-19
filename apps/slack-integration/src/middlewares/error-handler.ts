import type { NextFunction, Request, Response } from "express";
import { log } from "../utils/logger";

export function errorHandler(
  err: Error & { status?: number; statusCode?: number },
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const status = err.status || err.statusCode || 500;
  const message = err.message || "Internal Server Error";

  log.error(`[Error Handler] Caught exception: ${message}`, err);

  res.status(status).json({
    success: false,
    error: message,
    ...(process.env.NODE_ENV !== "production" ? { stack: err.stack } : {}),
  });
}
