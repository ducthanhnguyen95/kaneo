import type { App } from "@slack/bolt";
import { registerActions } from "./actions";
import { registerCommands } from "./commands";
import { registerEvents } from "./events";
import { registerViews } from "./views";

export function registerSlackHandlers(app: App): void {
  registerCommands(app);
  registerActions(app);
  registerViews(app);
  registerEvents(app);
}
