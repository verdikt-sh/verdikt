import { expect, it } from "vitest";

import { documentNameOf, sameDocument } from "~/lib/document-name";

it.each([
  [".verdikt/tasks/fix/plan.md", "plan.md"],
  [".verdikt/tasks/fix/variants/careful/plan.md", "plan.md"],
  [".verdikt/tasks/fix/variants/careful@r2/plan.md", "plan.md"],
  [".verdikt/runs/r1/try/careful/plan.md", "plan.md"],
  [".verdikt/runs/r1/try/careful/documents/plan.md", "plan.md"],
  [".verdikt/runs/r1/try/careful/", null],
  [".verdikt/runs/r1/try/careful/files/src/app.ts", null],
  [".verdikt/tasks/fix/notes/plan.md", null],
  ["plan.md", null],
  ["variants/careful/plan.md", null],
])("names the document %s is a version of", (path, name) => {
  expect(documentNameOf(path)).toBe(name);
});

it("tells two versions of a document from two files that share a name", () => {
  const plan = ".verdikt/tasks/fix/plan.md";
  expect(sameDocument(plan, ".verdikt/runs/r1/try/careful/plan.md")).toBe(true);
  expect(sameDocument(plan, ".verdikt/tasks/fix/spec.md")).toBe(false);
  expect(sameDocument(plan, "docs/plan.md")).toBe(false);
  expect(sameDocument("docs/plan.md", "docs/plan.md")).toBe(false);
});
