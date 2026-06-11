import { app, expressApp } from "./app";
import { initDB, pool } from "./config/db";
import { env, getAppPort } from "./config/env";
import { registerSlackHandlers } from "./slack";
import { log } from "./utils/logger";

async function bootstrap() {
  try {
    log.info(`[Startup] Starting Work Hub on env: ${env.NODE_ENV}`);

    await initDB();

    registerSlackHandlers(app);

    const port = getAppPort();

    // Start local Express server for Kaneo webhooks & health checks
    expressApp.listen(port, () => {
      log.info(`📡 [Server] HTTP Server listening on port: ${port}`);
    });

    // Start Slack app in Socket Mode
    await app.start();
    log.info("⚡️ [Slack] Socket Mode Slack App is running!");

    log.info("==================================================");
    log.info("🚀 [Server] Kaneo ➔ Slack Bot Middleware is running!");
    log.info(`🩺 [Health Check] ${env.APP_URL}/health`);
    log.info("==================================================");

    const gracefulShutdown = async (signal: string) => {
      log.info(
        `[Shutdown] Received ${signal} signal. Gracefully closing connections...`,
      );
      try {
        await pool.end();
        log.info("[Shutdown] Database Pool connection successfully closed.");
        process.exit(0);
      } catch (err) {
        log.error("[Shutdown] Error closing Database Pool connection", err);
        process.exit(1);
      }
    };

    process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
    process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  } catch (error) {
    log.error("❌ [Server] Critical error occurred during startup", error);
    process.exit(1);
  }
}

bootstrap();
