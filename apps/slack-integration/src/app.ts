import { App } from "@slack/bolt";
import express from "express";
import helmet from "helmet";
import { env, getAppPort } from "./config/env";
import { handleKaneoWebhook } from "./controllers/webhook";
import { errorHandler } from "./middlewares/error-handler";
import { requestLogger } from "./middlewares/request-logger";

export const expressApp = express();

expressApp.use(helmet());
expressApp.use(express.json({ limit: "10kb" }));
expressApp.use(express.urlencoded({ extended: true, limit: "10kb" }));
expressApp.use(requestLogger);

export const app = new App({
  token: env.SLACK_BOT_TOKEN,
  signingSecret: env.SLACK_SIGNING_SECRET,
  socketMode: true,
  appToken: env.SLACK_APP_TOKEN,
});

expressApp.post("/api/webhook/kaneo", handleKaneoWebhook(app));

expressApp.get("/health", (_req, res) => {
  res.status(200).json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    env: {
      port: getAppPort(),
      has_slack_token: !!env.SLACK_BOT_TOKEN,
      has_db_url: !!env.DATABASE_URL,
      node_env: env.NODE_ENV,
    },
  });
});

expressApp.use(errorHandler);
