import { ActivityUnsentSubjectService } from "@repo/core/modules/sync/services/unsent-subject/activity-unsent-subject.service";
import { describe, expect, it } from "vitest";

const args = { id: "task-1", updatedAt: "2026-11-14T10:00:00.000Z" };

describe("ActivityUnsentSubjectService", () => {
  it("speaks of the task, whose missing row on the server explains it, and has nothing to copy", async () => {
    const subjects = new ActivityUnsentSubjectService();

    const entry = { args, revision: 2 };

    const described = await subjects.describe([entry]);

    expect(subjects.parentOf(entry)).toEqual({
      name: "task.save",
      rowId: "task-1",
    });
    expect(described.get("task-1")).toEqual({
      kind: "activity",
      taskId: "task-1",
      title: "",
      path: null,
      threadId: null,
      copies: false,
    });
    await expect(subjects.textOf()).resolves.toBeNull();
  });
});
