import { describe, expect, it } from "vitest";

import { pathInTaskFolder } from "~/lib/task-folder";

describe("pathInTaskFolder", () => {
  it("leaves out the task folder of a task document", () => {
    expect(pathInTaskFolder(".verdikt/tasks/rate-limit/notes/plan.md")).toBe(
      "notes/plan.md",
    );
  });

  it("is null for a path outside a task folder", () => {
    expect(pathInTaskFolder("src/api/router.ts")).toBeNull();
    expect(pathInTaskFolder(".verdikt/tasks/rate-limit")).toBeNull();
  });
});
