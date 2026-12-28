import { CostWordingDomainService } from "@repo/core/modules/cost/domain/services/cost-wording/cost-wording.domain-service";
import { describe, expect, it } from "vitest";

describe("CostWordingDomainService", () => {
  const wording = new CostWordingDomainService();

  it.each([
    ["claude-opus-5-6", "Opus 5.6"],
    ["claude-sonnet-5", "Sonnet 5"],
    ["claude-haiku-4-5-20251001", "Haiku 4.5"],
    ["gpt-5.6", "GPT-5.6"],
    ["gpt-5.6-codex", "GPT-5.6 Codex"],
    ["grok-4.7", "Grok 4.7"],
    ["grok-4.5-latest", "Grok 4.5"],
    ["composer-2.5", "Composer 2.5"],
    ["claude-preview-7", "Preview 7"],
    ["some-model", "some-model"],
  ])("reads the model %s as %s", (model, name) => {
    expect(wording.model(model)).toBe(name);
  });

  it("names an agent Verdikt knows, and keeps the word of one it does not", () => {
    expect(wording.agent("claude")).toBe("Claude");
    expect(wording.agent("robot")).toBe("robot");
  });

  it("names a task nobody has any more", () => {
    expect(wording.taskTitle("Fix the login")).toBe("Fix the login");
    expect(wording.taskTitle(null)).toBe("Deleted task");
  });

  it("names a day, a week and a month", () => {
    expect(wording.day("2026-12-09")).toBe("Wed 9 Dec");
    expect(wording.week("2026-12-07")).toBe("Week of 7 Dec");
    expect(wording.month("2026-12-01")).toBe("December 2026");
  });
});
