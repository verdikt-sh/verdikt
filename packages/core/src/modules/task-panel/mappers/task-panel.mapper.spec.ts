import { VersionedJsonException } from "@repo/core/libs/exceptions/exception";
import { TaskPanelAggregate } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.aggregate";
import type { TaskPanel } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.catalog";
import { TaskPanelMapper } from "@repo/core/modules/task-panel/mappers/task-panel.mapper";
import { describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const AT = new Date("2026-12-05T10:00:00.000Z");
const LATER = new Date("2026-12-05T11:00:00.000Z");
const PANEL: TaskPanel = {
  tabs: [],
  active: null,
  full: false,
  dw: null,
  search: null,
  viewPosition: null,
};
const mapper = new TaskPanelMapper();

describe("TaskPanelMapper", () => {
  it("writes a task panel as its task, its versioned panel, its last session and its times", () => {
    expect(
      mapper.toPersistence(
        TaskPanelAggregate.keep({
          taskId: TASK,
          panel: PANEL,
          lastSessionId: null,
          savedAt: 42,
          at: AT,
        }),
      ),
    ).toEqual({
      task_id: TASK,
      panel: JSON.stringify({ v: 2, value: PANEL }),
      last_session_id: null,
      saved_at: 42,
      created_at: AT,
      updated_at: AT,
    });
  });

  it("reads a row back into the task panel it holds", () => {
    const panel = mapper.toDomain({
      task_id: TASK,
      panel: JSON.stringify({ v: 2, value: PANEL }),
      last_session_id: "s1",
      saved_at: 7,
      created_at: AT,
      updated_at: LATER,
    });

    expect([
      panel.taskId,
      panel.panel,
      panel.lastSessionId,
      panel.savedAt,
    ]).toEqual([TASK, PANEL, "s1", 7]);
    expect(panel.updatedAt).toEqual(LATER);
  });

  it("refuses a row whose panel it cannot read", () => {
    expect(() =>
      mapper.toDomain({
        task_id: TASK,
        panel: '{"v":2,"value":{"tabs":3}}',
        last_session_id: null,
        saved_at: 7,
        created_at: AT,
        updated_at: AT,
      }),
    ).toThrow(VersionedJsonException);
  });
});
