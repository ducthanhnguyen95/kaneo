import { Cron } from "croner";
import { runTimeLogMonitoringSweep } from "../time-log-monitoring/scheduler";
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

  jobs.push(new Cron("*/15 * * * *", runTimeLogMonitoringSweep));

  console.log(
    "⏰ Scheduler started (reminders, Slack sweeps and time-log monitoring registered)",
  );
}

export function shutdownScheduler(): void {
  for (const job of jobs) {
    job.stop();
  }
  jobs.length = 0;
}
