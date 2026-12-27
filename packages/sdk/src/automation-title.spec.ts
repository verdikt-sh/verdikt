import { describe, expect, it } from "vitest";

import {
  automationRunTitle,
  automationStampOf,
  readsAsAutomationRun,
  isRunFound,
} from "./automation-title.js";
import { TASK_TITLE_LENGTH } from "./task-title.js";

const MORNING = new Date(2026, 11, 5, 8, 3);

describe("the title of an automation's run", () => {
  it("writes the local date and time so that names sort by time", () => {
    expect(automationStampOf(MORNING)).toBe("2026-12-05 08h03m");
  });

  it("puts the name before the date", () => {
    expect(automationRunTitle("Client report", MORNING)).toBe(
      "Client report · 2026-12-05 08h03m",
    );
  });

  it("cuts the name and never the date", () => {
    const title = automationRunTitle("report ".repeat(40), MORNING);

    expect(Array.from(title).length).toBeLessThanOrEqual(TASK_TITLE_LENGTH);
    expect(title).toMatch(/^report report .*… · 2026-12-05 08h03m$/u);
  });

  it("keeps a name of exactly the room left", () => {
    const name = "x".repeat(100);

    expect(automationRunTitle(name, MORNING)).toBe(
      `${name} · 2026-12-05 08h03m`,
    );
  });
});

describe("readsAsAutomationRun", () => {
  it("knows the title it writes, and no other", () => {
    expect(readsAsAutomationRun(automationRunTitle("Report", MORNING))).toBe(
      true,
    );
    expect(readsAsAutomationRun("Report 2026-12-05 08h03m")).toBe(false);
    expect(readsAsAutomationRun("Fix the export")).toBe(false);
  });
});

describe("the search of a run by its date", () => {
  it("finds a run by a part of its date or its time", () => {
    expect(isRunFound(MORNING, "")).toBe(true);
    expect(isRunFound(MORNING, " 2026-12 ")).toBe(true);
    expect(isRunFound(MORNING, "08H03")).toBe(true);
    expect(isRunFound(MORNING, "2026-11")).toBe(false);
  });

  it("finds none by the letters every date has", () => {
    expect(isRunFound(MORNING, "h")).toBe(false);
    expect(isRunFound(MORNING, "m")).toBe(false);
  });
});
