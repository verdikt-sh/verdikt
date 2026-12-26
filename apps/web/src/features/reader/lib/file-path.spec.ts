import { expect, it } from "vitest";

import { fileName, shownPathOf } from "~/features/reader/lib/file-path";

it("names a file by the last part of its path", () => {
  expect(fileName("src/api/router.ts")).toBe("router.ts");
  expect(fileName("README.md")).toBe("README.md");
});

it("shows a worktree file by its path in the worktree, and a task document by its path in the task folder", () => {
  expect(shownPathOf("docs/architecture/api/rate-limiting.md")).toBe(
    "docs/architecture/api/rate-limiting.md",
  );
  expect(shownPathOf(".verdikt/tasks/fix-the-login/plan.md")).toBe("plan.md");
  expect(shownPathOf(".verdikt/tasks/fix-the-login/notes/day-1.md")).toBe(
    "notes/day-1.md",
  );
  expect(shownPathOf("plan.md")).toBe("plan.md");
  expect(shownPathOf(".verdikt/tasks/plan.md")).toBe(".verdikt/tasks/plan.md");
});
