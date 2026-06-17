import { and, eq } from "drizzle-orm";
import db from "../../database";
import { taskFollowerTable } from "../../database/schema";

async function unfollowTask(taskId: string, userId: string) {
  await db
    .delete(taskFollowerTable)
    .where(
      and(
        eq(taskFollowerTable.taskId, taskId),
        eq(taskFollowerTable.userId, userId),
      ),
    );
}

export default unfollowTask;
