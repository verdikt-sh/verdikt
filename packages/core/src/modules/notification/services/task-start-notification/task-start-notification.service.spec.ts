import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TaskStartNotificationService } from "@repo/core/modules/notification/services/task-start-notification/task-start-notification.service";
import { ScriptRunFailedEvent } from "@repo/core/modules/script/domain/script-run/script-run-failed.event";
import { ScriptRunStartedEvent } from "@repo/core/modules/script/domain/script-run/script-run-started.event";
import { WorktreeFailedEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-failed.event";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = documentTaskId(1);
const CLEARED = { kind: "notification", id: `task-not-started:${TASK}` };

describe("TaskStartNotificationService", () => {
  let directory: string;
  let bed: NotificationBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-notification-"));
    bed = await bootNotifications(directory);
    await bed.createTask({ index: 1, title: "Ship the sync" });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function told(
    event: Parameters<TaskStartNotificationService["handle"]>[0],
  ): Promise<void> {
    return bed.module.get(TaskStartNotificationService).handle(event);
  }

  function scriptFailed(script: "launch" | "teardown"): Promise<void> {
    return told(
      new ScriptRunFailedEvent({
        taskId: TASK,
        script,
        failure: "exit",
        exitCode: 2,
        signal: null,
      }),
    );
  }

  it("says why the worktree of a task was not made, and opens the task", async () => {
    await told(new WorktreeFailedEvent(TASK, "git-missing"));

    expect(bed.notifier.notified).toEqual([
      {
        id: `task-not-started:${TASK}`,
        kind: "step-failed",
        title: "Ship the sync",
        subtitle: "Not started",
        body: "Git is not installed on this device.",
        target: { kind: "task", taskId: TASK },
        sound: true,
      },
    ]);
  });

  it("says the launch script of a task failed, and nothing of its teardown", async () => {
    await scriptFailed("launch");
    await scriptFailed("teardown");

    expect(bed.notifier.notified.map(({ body }) => body)).toEqual([
      "Its launch script ended with exit code 2.",
    ]);
  });

  it("clears it once the worktree is ready or launch runs again, not once teardown runs", async () => {
    await told(new WorktreeFailedEvent(TASK, "timed-out"));
    await told(new ScriptRunStartedEvent(TASK, "teardown", "print"));
    expect(bed.notifier.cleared).not.toContainEqual(CLEARED);

    await told(new WorktreeReadyEvent(TASK, "/repo", "/worktree"));
    expect(bed.notifier.cleared).toContainEqual(CLEARED);

    await scriptFailed("launch");
    await told(new ScriptRunStartedEvent(TASK, "launch", "print"));
    expect(
      bed.notifier.cleared.filter(
        (scope) => scope.kind === "notification" && scope.id === CLEARED.id,
      ),
    ).toHaveLength(2);
  });

  it("says nothing of a task that is off", async () => {
    await bed.turnTask({ index: 1, state: "off" });

    await scriptFailed("launch");

    expect(bed.notifier.notified).toEqual([]);
  });
});
