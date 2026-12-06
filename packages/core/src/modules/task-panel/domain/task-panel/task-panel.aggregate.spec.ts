import { TaskPanelAggregate } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.aggregate";
import type { TaskPanel } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.catalog";
import { describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const AT = new Date("2026-12-05T10:00:00.000Z");

const PANEL: TaskPanel = {
  tabs: [
    {
      path: "plan.md",
      view: null,
      at: "rollout",
      lines: null,
      scroll: null,
      thread: null,
    },
  ],
  active: "plan.md",
  full: false,
  dw: null,
  search: null,
  viewPosition: null,
};

describe("TaskPanelAggregate", () => {
  it("keeps a task's panel under the task's id, with its last session and the page's time", () => {
    const kept = TaskPanelAggregate.keep({
      taskId: TASK,
      panel: PANEL,
      lastSessionId: SESSION,
      savedAt: 1700,
      at: AT,
    });

    expect({
      id: kept.id,
      taskId: kept.taskId,
      panel: kept.panel,
      lastSessionId: kept.lastSessionId,
      savedAt: kept.savedAt,
      createdAt: kept.createdAt,
      updatedAt: kept.updatedAt,
    }).toEqual({
      id: TASK,
      taskId: TASK,
      panel: PANEL,
      lastSessionId: SESSION,
      savedAt: 1700,
      createdAt: AT,
      updatedAt: AT,
    });
  });

  it("encodes its panel as versioned JSON", () => {
    const kept = TaskPanelAggregate.keep({
      taskId: TASK,
      panel: PANEL,
      lastSessionId: null,
      savedAt: 1,
      at: AT,
    });

    expect(JSON.parse(kept.encodedPanel())).toEqual({ v: 2, value: PANEL });
  });

  it("refuses a panel whose shape is not a task panel's", () => {
    expect(() =>
      TaskPanelAggregate.keep({
        taskId: TASK,
        panel: { ...PANEL, active: 3 } as unknown as TaskPanel,
        lastSessionId: null,
        savedAt: 1,
        at: AT,
      }).encodedPanel(),
    ).toThrow(/version 2/u);
  });
});
