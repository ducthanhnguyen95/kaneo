import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock the database to prevent database connections and return mock values
vi.mock("../../../apps/api/src/database", () => {
  return {
    default: {
      select: vi.fn().mockReturnThis(),
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockImplementation(() => {
        return [
          {
            id: "task-1",
            projectId: "proj-1",
            title: "Task 1",
            status: "todo",
            userId: "user-assignee",
          },
        ];
      }),
    },
  };
});

// Mock createNotification to prevent database inserts
vi.mock(
  "../../../apps/api/src/notification/controllers/create-notification",
  () => {
    return {
      default: vi.fn(),
    };
  },
);

// Mock task-bot-client
const mockSendToTaskBot = vi.fn();
vi.mock("../../../apps/api/src/utils/task-bot-client", () => {
  return {
    sendToTaskBot: (...args: unknown[]) => mockSendToTaskBot(...args),
  };
});

// Mock events to avoid side effects of imports
vi.mock("../../../apps/api/src/events", () => {
  const subscribers: Record<string, (...args: never[]) => unknown> = {};
  return {
    subscribeToEvent: vi.fn().mockImplementation((name, cb) => {
      subscribers[name] = cb;
    }),
    publishEvent: vi.fn().mockImplementation(async (name, data) => {
      if (subscribers[name]) {
        await subscribers[name](data);
      }
    }),
  };
});

import { publishEvent } from "../../../apps/api/src/events/index";
import {
  flushTaskUpdateBuffer,
  taskUpdateBuffers,
} from "../../../apps/api/src/notification/index";

describe("Notification Buffering & Flush System", () => {
  beforeEach(() => {
    taskUpdateBuffers.clear();
    mockSendToTaskBot.mockClear();
  });

  it("should initialize a buffer on first field change and group subsequent updates", async () => {
    await publishEvent("task.title_changed", {
      taskId: "task-1",
      projectId: "proj-1",
      userId: "user-1",
      oldTitle: "Original Title",
      newTitle: "Modified Title",
    });

    const buffer = taskUpdateBuffers.get("task-1_user-1");
    expect(buffer).toBeDefined();
    expect(buffer?.projectId).toBe("proj-1");
    expect(buffer?.userId).toBe("user-1");
    expect(buffer?.changes.title).toEqual({
      oldValue: "Original Title",
      newValue: "Modified Title",
    });

    // Subsequent update updates the newValue, keeping the original oldValue
    await publishEvent("task.title_changed", {
      taskId: "task-1",
      projectId: "proj-1",
      userId: "user-1",
      oldTitle: "Modified Title",
      newTitle: "Final Title",
    });

    expect(buffer?.changes.title).toEqual({
      oldValue: "Original Title",
      newValue: "Final Title",
    });
  });

  it("should trim and remove change if oldValue.trim() === newValue.trim()", async () => {
    await publishEvent("task.title_changed", {
      taskId: "task-1",
      projectId: "proj-1",
      userId: "user-1",
      oldTitle: "Original Title",
      newTitle: " Original Title   ",
    });

    // Since trimmed values are identical, no buffer is created or key is deleted
    expect(taskUpdateBuffers.get("task-1_user-1")).toBeUndefined();
  });

  it("should delete the buffer completely if all accumulated changes cancel out", async () => {
    await publishEvent("task.title_changed", {
      taskId: "task-1",
      projectId: "proj-1",
      userId: "user-1",
      oldTitle: "Original Title",
      newTitle: "Changed Title",
    });

    expect(taskUpdateBuffers.get("task-1_user-1")).toBeDefined();

    // Change title back to the original value
    await publishEvent("task.title_changed", {
      taskId: "task-1",
      projectId: "proj-1",
      userId: "user-1",
      oldTitle: "Changed Title",
      newTitle: "Original Title",
    });

    expect(taskUpdateBuffers.get("task-1_user-1")).toBeUndefined();
  });

  it("should buffer status and assignee changes correctly", async () => {
    await publishEvent("task.status_changed", {
      taskId: "task-1",
      projectId: "proj-1",
      userId: "user-1",
      oldStatus: "todo",
      newStatus: "in-progress",
      title: "Task 1",
    });

    const buffer = taskUpdateBuffers.get("task-1_user-1");
    expect(buffer?.statusChange).toEqual({
      oldStatus: "todo",
      newStatus: "in-progress",
    });

    await publishEvent("task.assignee_changed", {
      taskId: "task-1",
      userId: "user-1",
      oldAssignee: "user-old",
      newAssignee: "user-new",
      newAssigneeId: "user-new-id",
      title: "Task 1",
    });

    expect(buffer?.assigneeChange).toEqual({
      oldAssigneeId: "user-old",
      newAssigneeId: "user-new-id",
    });
  });

  it("should flush status change, assignee change, and task updates separately when flush is triggered", async () => {
    await publishEvent("task.status_changed", {
      taskId: "task-1",
      projectId: "proj-1",
      userId: "user-1",
      oldStatus: "todo",
      newStatus: "done",
      title: "Task 1",
    });

    await publishEvent("task.assignee_changed", {
      taskId: "task-1",
      userId: "user-1",
      oldAssignee: "user-old",
      newAssignee: "user-new",
      newAssigneeId: "user-new-id",
      title: "Task 1",
    });

    await publishEvent("task.title_changed", {
      taskId: "task-1",
      projectId: "proj-1",
      userId: "user-1",
      oldTitle: "Title A",
      newTitle: "Title B",
    });

    const sent = await flushTaskUpdateBuffer("task-1");
    expect(sent).toBe(true);

    // After flush, buffer should be cleaned up
    expect(taskUpdateBuffers.get("task-1_user-1")).toBeUndefined();

    // Verify webhook client invocations
    expect(mockSendToTaskBot).toHaveBeenCalledTimes(3);

    // Call 1: Assignee changed
    expect(mockSendToTaskBot).toHaveBeenNthCalledWith(
      1,
      "task.assignee_changed",
      expect.objectContaining({
        id: "task-1",
        userId: "user-new-id",
        currentUserId: "user-1",
      }),
    );

    // Call 2: Status changed
    expect(mockSendToTaskBot).toHaveBeenNthCalledWith(
      2,
      "task.status_changed",
      expect.objectContaining({
        id: "task-1",
        oldStatus: "todo",
        newStatus: "done",
        currentUserId: "user-1",
      }),
    );

    // Call 3: General update (title)
    expect(mockSendToTaskBot).toHaveBeenNthCalledWith(
      3,
      "task.updated",
      expect.objectContaining({
        id: "task-1",
        changes: {
          title: { oldValue: "Title A", newValue: "Title B" },
        },
        currentUserId: "user-1",
      }),
    );
  });
});
