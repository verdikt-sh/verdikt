import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { LockedCopiesFilesService } from "@repo/core/modules/team/services/locked-copies/locked-copies-files.service";
import { bootTeam, type TeamBed } from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("LockedCopiesFilesService", () => {
  let directory: string;
  let bed: TeamBed;
  let files: LockedCopiesFilesService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-locked-copies-files-"));
    bed = await bootTeam({ directory });
    files = bed.module.get(LockedCopiesFilesService);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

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

  it("names the task folder after the first document right in one", () => {
    expect(
      files.taskFolderOf([
        "docs/architecture.md",
        ".verdikt/tasks/fix-the-login/notes/deep.md",
        ".verdikt/tasks/fix-the-login/plan.md",
        ".verdikt/tasks/other/plan.md",
      ]),
    ).toBe("fix-the-login");
    expect(files.taskFolderOf(["docs/architecture.md"])).toBeNull();
  });
});
