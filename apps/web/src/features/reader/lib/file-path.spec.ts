import { expect, it } from "vitest";

import {
  documentKindOf,
  fileName,
  iconKindOf,
  shownPathOf,
} from "~/features/reader/lib/file-path";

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

it("draws a file by the kind its extension names", () => {
  expect(iconKindOf("docs/plan.md")).toBe("markdown");
  expect(iconKindOf("NOTES.Markdown")).toBe("markdown");
  expect(iconKindOf("report.html")).toBe("html");
  expect(iconKindOf("old/report.HTM")).toBe("html");
  expect(iconKindOf("src/api/router.ts")).toBe("text");
  expect(iconKindOf("Makefile")).toBe("text");
});

it("knows a document only by the extensions the host lists as documents", () => {
  expect(documentKindOf("docs/plan.MD")).toBe("markdown");
  expect(documentKindOf("report.html")).toBe("html");
  expect(documentKindOf("old/report.htm")).toBeNull();
  expect(documentKindOf("NOTES.markdown")).toBeNull();
  expect(documentKindOf("src/api/router.ts")).toBeNull();
});
