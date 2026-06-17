import db from "../../database";
import { taskFollowerTable } from "../../database/schema";

async function followTask(taskId: string, userId: string) {
  await db
    .insert(taskFollowerTable)
    .values({
      taskId,
      userId,
    })
    .onConflictDoNothing();
}

export default followTask;
