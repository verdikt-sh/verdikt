import {
  VersionedJsonException,
  VersionedJsonFromNewerVersionException,
} from "@repo/core/libs/exceptions/exception";
import {
  type TaskPanel,
  TASK_PANEL_JSON,
} from "@repo/core/modules/task-panel/domain/task-panel/task-panel.catalog";
import { describe, expect, it } from "vitest";

const PANEL: TaskPanel = {
  tabs: [
    {
      path: ".verdikt/tasks/fix-the-login/plan.md",
      view: "source",
      at: null,
      lines: "12-30",
      scroll: null,
      thread: null,
    },
    {
      path: "docs/report.html",
      view: null,
      at: null,
      lines: null,
      scroll: { x: 0, y: 420, fingerprint: "1200x800" },
      thread: "0190a3c2-7b1e-7c00-9000-000000000001",
    },
  ],
  active: "docs/report.html",
  full: false,
  dw: 700,
  search: "plan",
  viewPosition: 640,
};

describe("TASK_PANEL_JSON", () => {
  it("stores a task's panel under version 2 and reads it back as it was", () => {
    const stored = TASK_PANEL_JSON.stringify(PANEL);

    expect(JSON.parse(stored)).toMatchObject({ v: 2 });
    expect(TASK_PANEL_JSON.parse(stored)).toEqual(PANEL);
  });

  it("reads a panel stored under version 1 with its task view at the top", () => {
    const { viewPosition: _dropped, ...older } = PANEL;

    expect(
      TASK_PANEL_JSON.parse(JSON.stringify({ v: 1, value: older })),
    ).toEqual({ ...PANEL, viewPosition: null });
  });

  it("refuses a task view scrolled above its top", () => {
    expect(() =>
      TASK_PANEL_JSON.parse(
        JSON.stringify({ v: 2, value: { ...PANEL, viewPosition: -1 } }),
      ),
    ).toThrow(VersionedJsonException);
  });

  it("refuses a panel whose tab has no path", () => {
    expect(() =>
      TASK_PANEL_JSON.parse(
        JSON.stringify({ v: 2, value: { ...PANEL, tabs: [{ path: "" }] } }),
      ),
    ).toThrow(VersionedJsonException);
  });

  it("refuses a panel written by a newer version it does not know", () => {
    expect(() =>
      TASK_PANEL_JSON.parse(JSON.stringify({ v: 3, value: PANEL })),
    ).toThrow(VersionedJsonFromNewerVersionException);
  });
});
