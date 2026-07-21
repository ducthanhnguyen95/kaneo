import { and, desc, eq, exists, isNull, ne, or } from "drizzle-orm";
import db from "../../database";
import {
  notificationTable,
  projectTable,
  taskTable,
} from "../../database/schema";
import { visibleProjectCondition } from "../../utils/project-visibility";

async function getNotifications(userId: string) {
  const notifications = await db
    .select()
    .from(notificationTable)
    .where(
      and(
        eq(notificationTable.userId, userId),
        or(
          isNull(notificationTable.resourceType),
          ne(notificationTable.resourceType, "task"),
          exists(
            db
              .select({ id: taskTable.id })
              .from(taskTable)
              .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
              .where(
                and(
                  eq(taskTable.id, notificationTable.resourceId),
                  visibleProjectCondition(userId),
                ),
              ),
          ),
        ),
      ),
    )
    .orderBy(desc(notificationTable.createdAt))
    .limit(50);

  return notifications;
}

export default getNotifications;
