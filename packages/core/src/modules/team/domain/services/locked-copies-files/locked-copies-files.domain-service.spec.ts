import { LockedCopiesFilesDomainService } from "@repo/core/modules/team/domain/services/locked-copies-files/locked-copies-files.domain-service";
import { describe, expect, it } from "vitest";

describe("LockedCopiesFilesDomainService", () => {
  const files = new LockedCopiesFilesDomainService();

  it.each([
    { path: ".verdikt/tasks/fix-the-login/plan.md", copy: "plan.md" },
    { path: ".verdikt/tasks/fix-the-login/review.html", copy: "review.html" },
    { path: "docs/architecture.md", copy: "repo/docs/architecture.md" },
    { path: "README.md", copy: "repo/README.md" },
    {
      path: ".verdikt/tasks/fix-the-login/notes/deep.md",
      copy: "repo/.verdikt/tasks/fix-the-login/notes/deep.md",
    },
  ])("copies $path to $copy", ({ path, copy }) => {
    expect(files.copyOf(path)).toBe(copy);
  });

  it.each([
    { path: ".verdikt/tasks/fix-the-login/plan.md", copy: "plan.md" },
    { path: "docs/architecture.md", copy: null },
    { path: ".verdikt/tasks/fix-the-login/notes/deep.md", copy: null },
  ])("locks $path as $copy", ({ path, copy }) => {
    expect(files.lockedCopyOf(path)).toBe(copy);
  });
});
