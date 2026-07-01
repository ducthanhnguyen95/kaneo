import { Cron } from "croner";
import { checkDueDateReminders } from "./due-date-reminders";
import { runDynamicSlackSweeps } from "./slack-sweeps";

const jobs: Cron[] = [];

export function initializeScheduler(): void {
  jobs.push(new Cron("*/5 * * * *", checkDueDateReminders));

  // Slack Cron Sweeps (TASK-05) - run check every 5 minutes
  jobs.push(
    new Cron(
      "*/5 * * * *",
      { timezone: "Asia/Ho_Chi_Minh" },
      runDynamicSlackSweeps,
    ),
  );

  console.log(
    "⏰ Scheduler started (due date reminders and dynamic Slack sweeps registered)",
  );
}

export function shutdownScheduler(): void {
  for (const job of jobs) {
    job.stop();
  }
  jobs.length = 0;
}
