import {
  SYNC_NAME_MAX,
  SYNC_RUN_STATUS_MAX,
} from "@repo/server-contract/sync.contract";
import { describe, expect, it } from "vitest";

import { TaskActivitySaveReader } from "~/sync/domain/mutation/task-activity-save.mutation";

const TASK_ID = "01970000-0000-7000-8000-000000000001";

function activity(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: TASK_ID,
    visibility: "organization",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    deletedAt: null,
    flowName: "ship",
    personal: false,
    runStatus: "running",
    stepName: "review",
    stepRound: 1,
    stepIndex: 4,
    stepCount: 8,
    sessions: 3,
    working: 1,
    needsInput: 0,
    failed: 0,
    ...overrides,
  };
}

describe("a taskActivity.save mutation", () => {
  const reader = new TaskActivitySaveReader();

  it("reads the activity of a task and targets its row, under the task that holds it", () => {
    expect(reader.read(activity())).toEqual({
      name: "taskActivity.save",
      args: activity(),
      target: { table: "task_activity", id: TASK_ID },
      parent: { table: "task", id: TASK_ID, attach: "owner" },
    });
  });

  it("reads a task with no flow, and keeps a run status it does not know as it came, for the apps that know it", () => {
    expect(
      reader.read(
        activity({ flowName: null, runStatus: null, stepName: null }),
      ),
    ).not.toBeNull();
    expect(reader.read(activity({ runStatus: "paused" }))?.args.runStatus).toBe(
      "paused",
    );
  });

  it("refuses a run status empty or longer than the server keeps", () => {
    expect(reader.read(activity({ runStatus: "" }))).toBeNull();
    expect(
      reader.read(activity({ runStatus: "s".repeat(SYNC_RUN_STATUS_MAX + 1) })),
    ).toBeNull();
  });

  it("refuses the names of a personal flow, which never leave the device", () => {
    expect(
      reader.read(activity({ personal: true, flowName: null, stepName: null })),
    ).not.toBeNull();
    expect(
      reader.read(activity({ personal: true, stepName: null })),
    ).toBeNull();
    expect(
      reader.read(activity({ personal: true, flowName: null })),
    ).toBeNull();
  });

  it("refuses a name longer than the server keeps and a negative count", () => {
    expect(
      reader.read(activity({ flowName: "f".repeat(SYNC_NAME_MAX + 1) })),
    ).toBeNull();
    expect(reader.read(activity({ working: -1 }))).toBeNull();
  });
});
