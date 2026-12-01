import { WorktreePathDomainService } from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import { describe, expect, it } from "vitest";

const paths = new WorktreePathDomainService();

describe("WorktreePathDomainService", () => {
  describe("the folders a new worktree cannot take", () => {
    it("takes what is on disk, the rows in the folder, and git's entries in it or in its real path", () => {
      expect(
        paths.takenFolders({
          folder: "/home/Verdikt/worktrees/platform",
          real: "/private/home/Verdikt/worktrees/platform",
          onDisk: ["on-disk"],
          kept: [
            "/home/Verdikt/worktrees/platform/kept",
            "/home/Verdikt/worktrees/other/elsewhere",
          ],
          held: [
            "/home/Verdikt/worktrees/platform/held",
            "/private/home/Verdikt/worktrees/platform/held-real",
            "/elsewhere/not-ours",
          ],
        }),
      ).toEqual(["on-disk", "kept", "held", "held-real"]);
    });
  });

  describe("a path relative to the worktree", () => {
    it.each([
      ["src/app.ts", "src/app.ts"],
      ["./src//app.ts", "src/app.ts"],
      ["src/./app.ts/", "src/app.ts"],
      [".verdikt/tasks/fix/plan.md", ".verdikt/tasks/fix/plan.md"],
      ["a file with spaces.md", "a file with spaces.md"],
      ["..foo/a.md", "..foo/a.md"],
    ])("keeps %j as %j", (path, kept) => {
      expect(paths.safe(path)).toBe(kept);
    });

    it.each([
      ["an empty path", ""],
      ["the worktree itself", "."],
      ["the worktree itself, written with slashes", "./"],
      ["an absolute path", "/etc/passwd"],
      ["a parent at the start", "../secret.md"],
      ["a parent in the middle", "src/../../secret.md"],
      ["a parent at the end", "src/.."],
      ["a NUL", "src/app.ts\0.md"],
    ])("refuses %s", (_case, path) => {
      expect(paths.safe(path)).toBeNull();
    });
  });

  describe("an absolute path", () => {
    it("is kept as it is", () => {
      expect(paths.absolute("/a/wt/docs/notes.md")).toBe("/a/wt/docs/notes.md");
    });

    it.each([
      ["a relative path", "docs/notes.md"],
      ["an empty path", ""],
      ["a NUL", "/a/wt/notes.md\0.md"],
    ])("refuses %s", (_case, path) => {
      expect(paths.absolute(path)).toBeNull();
    });
  });

  describe("a document of the task folder", () => {
    it("is the file of that name in the task folder", () => {
      expect(paths.document({ slug: "fix-the-login", name: "plan.md" })).toBe(
        ".verdikt/tasks/fix-the-login/plan.md",
      );
    });

    it.each([
      ["an empty name", ""],
      ["the folder itself", "."],
      ["its parent", ".."],
      ["a name with a slash", "deep/plan.md"],
      ["a name that climbs out", "../../secret.md"],
      ["a name with a NUL", "plan\0.md"],
    ])("refuses %s", (_case, name) => {
      expect(paths.document({ slug: "fix-the-login", name })).toBeNull();
    });
  });

  describe("the task folder", () => {
    it("is the folder named after the slug under the tasks folder", () => {
      expect(paths.taskFolder("fix-the-login")).toBe(
        ".verdikt/tasks/fix-the-login",
      );
    });
  });

  describe("the name of a file right in a task folder", () => {
    it.each([
      [".verdikt/tasks/fix-the-login/plan.md", "plan.md"],
      [".verdikt/tasks/other/page.html", "page.html"],
      [".verdikt/tasks/fix-the-login/deep/inside.md", null],
      [".verdikt/tasks/plan.md", null],
      ["docs/plan.md", null],
      [".verdikt/tasks-old/fix/plan.md", null],
    ])("of %j is %j", (path, name) => {
      expect(paths.taskFolderNameOf(path)).toBe(name);
    });
  });

  describe("a file right in a task folder", () => {
    it.each([
      [
        ".verdikt/tasks/fix-the-login/plan.md",
        { slug: "fix-the-login", name: "plan.md" },
      ],
      [".verdikt/tasks/fix-the-login/deep/inside.md", null],
      [".verdikt/tasks/plan.md", null],
      [".verdikt/tasks//plan.md", null],
      [".verdikt/tasks/fix-the-login/", null],
      ["docs/plan.md", null],
      [".verdikt/tasks/../plan.md", null],
      [".verdikt/tasks/./plan.md", null],
      [".verdikt/tasks/fix-the-login/..", null],
      [".verdikt/tasks/fix\\..\\up/plan.md", null],
      [".verdikt/tasks/fix\0/plan.md", null],
      [".verdikt/tasks/fix-the-login/plan\0.md", null],
    ])("of %j is %j", (path, file) => {
      expect(paths.taskFolderFileOf(path)).toEqual(file);
    });
  });

  describe("a file name with one of the wanted extensions", () => {
    it.each([
      ["plan.md", true],
      ["PAGE.HTML", true],
      ["notes.txt", false],
      ["md", false],
    ])("%j is kept: %j", (name, kept) => {
      expect(paths.withExtensions([".md", ".Html"])(name)).toBe(kept);
    });
  });
});
