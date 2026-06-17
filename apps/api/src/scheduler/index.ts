import { Cron } from "croner";
import { checkDueDateReminders } from "./due-date-reminders";
import {
  runDailyDigestSweep,
  runDueDateReminderSweep,
  runOverdueWarningSweep,
} from "./slack-sweeps";

const jobs: Cron[] = [];

export function initializeScheduler(): void {
  jobs.push(new Cron("*/5 * * * *", checkDueDateReminders));

  // Slack Cron Sweeps (TASK-05)
  jobs.push(
    new Cron(
      "5 0 * * *",
      { timezone: "Asia/Ho_Chi_Minh" },
      runDueDateReminderSweep,
    ),
  );
  jobs.push(
    new Cron(
      "0 6 * * *",
      { timezone: "Asia/Ho_Chi_Minh" },
      runOverdueWarningSweep,
    ),
  );
  jobs.push(
    new Cron(
      "0 9 * * 1-5",
      { timezone: "Asia/Ho_Chi_Minh" },
      runDailyDigestSweep,
    ),
  );

  console.log(
    "⏰ Scheduler started (due date reminders every 5 minutes + Slack sweeps registered)",
  );
}

export function shutdownScheduler(): void {
  for (const job of jobs) {
    job.stop();
  }
  jobs.length = 0;
}
