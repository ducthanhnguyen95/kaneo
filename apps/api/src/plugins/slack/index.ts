import type { IntegrationPlugin } from "../types";
import { validateSlackConfig } from "./config";

export const slackPlugin: IntegrationPlugin = {
  type: "slack",
  name: "Slack",
  validateConfig: validateSlackConfig,
};
