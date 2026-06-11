import type { NextFunction, Request, Response } from "express";
import { log } from "../utils/logger";

export function requestLogger(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const start = Date.now();
  const { method, url } = req;

  res.on("finish", () => {
    const duration = Date.now() - start;
    const { statusCode } = res;

    if (statusCode >= 500) {
      log.error(`[HTTP] ${method} ${url} ${statusCode} - ${duration}ms`);
    } else if (statusCode >= 400) {
      log.warn(`[HTTP] ${method} ${url} ${statusCode} - ${duration}ms`);
    } else {
      log.info(`[HTTP] ${method} ${url} ${statusCode} - ${duration}ms`);
    }
  });

  next();
}
