import { TaskTitleDomainService } from "@repo/core/modules/task/domain/services/task-title/task-title.domain-service";
import { describe, expect, it } from "vitest";

describe("TaskTitleDomainService", () => {
  const titles = new TaskTitleDomainService();

  it("keeps a title no task has", () => {
    expect(titles.free("Release 1.2", ["Release 1.1"])).toBe("Release 1.2");
  });

  it("adds the first free number to a title a task already has", () => {
    expect(titles.free("Release 1.2", ["Release 1.2"])).toBe("Release 1.2 (2)");
    expect(titles.free("Release 1.2", ["Release 1.2", "Release 1.2 (2)"])).toBe(
      "Release 1.2 (3)",
    );
  });

  it("cuts a long title so its number still shows", () => {
    const taken = `${"a".repeat(119)}…`;

    expect(titles.free("a".repeat(200), [taken])).toBe(
      `${"a".repeat(115)}… (2)`,
    );
  });
});
