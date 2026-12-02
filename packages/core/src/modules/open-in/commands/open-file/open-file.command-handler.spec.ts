import { CommandBus } from "@nestjs/cqrs";
import { OpenFileCommand } from "@repo/core/modules/open-in/commands/open-file/open-file.command";
import { SaveOpenInCommand } from "@repo/core/modules/open-in/commands/save-open-in/save-open-in.command";
import {
  OpenInAppMissingException,
  OpenInFolderMissingException,
  OpenInWorktreeNotReadyException,
} from "@repo/core/modules/open-in/domain/open-in/open-in.exceptions";
import {
  bootOpenIn,
  type OpenInBed,
  openInTaskId,
} from "@repo/core/test-utils/open-in-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const WORKTREE = "/fake/home/Verdikt/worktrees/platform/fix-the-login";
const NOTES = `${WORKTREE}/docs/notes.md`;
const TMUX = {
  id: "8b0f6e8e-1d1a-4c51-9f6e-2b1d8a1f0c11",
  kind: "command" as const,
  name: "nvim",
  command: "nvim {path}",
};
const NOT_FOUND = { outcome: "not-found", name: null, shown: null };

describe("OpenFileCommandHandler", () => {
  let bed: OpenInBed;
  let taskId: string;

  async function boot(detected: readonly string[]): Promise<void> {
    bed = await bootOpenIn({ detected });
    taskId = await bed.createTask({ index: 1, title: "Fix the login" });
    await vi.waitFor(() => bed.worktreeOf(taskId));
    bed.folders.addFolder(WORKTREE);
    bed.folders.addFile(NOTES);
  }

  function open(path: string, id = taskId) {
    return bed.module
      .get(CommandBus)
      .execute(new OpenFileCommand({ taskId: id, path }));
  }

  afterEach(async () => {
    await bed.module.close();
  });

  it("opens a file given relative to the worktree in the first visible editor", async () => {
    await boot(["finder", "zed"]);

    await expect(open("docs/notes.md")).resolves.toEqual({
      outcome: "opened",
      name: "Zed",
      shown: "~/Verdikt/worktrees/platform/fix-the-login/docs/notes.md",
    });
    expect(bed.launcher.plans).toEqual([
      {
        itemId: "zed",
        program: "open",
        args: ["-b", "dev.zed.Zed", NOTES],
        cwd: "/",
        env: {},
      },
    ]);
  });

  it("opens a file given by its absolute path in a custom command first in the list", async () => {
    await boot(["finder", "zed"]);
    await bed.module
      .get(CommandBus)
      .execute(new SaveOpenInCommand({ items: [TMUX] }));

    await expect(open(NOTES)).resolves.toEqual({
      outcome: "opened",
      name: "nvim",
      shown: "nvim ~/Verdikt/worktrees/platform/fix-the-login/docs/notes.md",
    });
    expect(bed.launcher.plans[0]).toMatchObject({
      program: "shell",
      cwd: WORKTREE,
      env: { VERDIKT_OPEN_PATH: NOTES },
    });
  });

  it("opens the file with Finder when the list has no visible editor", async () => {
    await boot(["finder", "terminal"]);

    await expect(open("docs/notes.md")).resolves.toMatchObject({
      name: "Finder",
    });
    expect(bed.launcher.plans[0]?.args).toEqual([NOTES]);
  });

  it("opens where a link inside the worktree leads, when it stays inside", async () => {
    await boot(["finder"]);
    bed.folders.addLink(`${WORKTREE}/latest.md`, NOTES);

    await open("latest.md");

    expect(bed.launcher.plans[0]?.args).toEqual([NOTES]);
  });

  it.each([
    ["a file that does not exist", "docs/missing.md"],
    ["a folder", "docs"],
    ["an absolute path outside the worktree", "/etc/hosts"],
    ["a relative path that climbs out", "../other/notes.md"],
    ["a link that leads out of the worktree", "escape.md"],
  ])("answers not found for %s, and opens nothing", async (_case, path) => {
    await boot(["finder"]);
    bed.folders.addFolder(`${WORKTREE}/docs`);
    bed.folders.addFile("/etc/hosts");
    bed.folders.addFile("/fake/home/Verdikt/worktrees/platform/other/notes.md");
    bed.folders.addLink(`${WORKTREE}/escape.md`, "/etc/hosts");

    await expect(open(path)).resolves.toEqual(NOT_FOUND);
    expect(bed.launcher.plans).toEqual([]);
  });

  it("says the worktree is not ready for a task without one", async () => {
    await boot(["finder"]);

    await expect(open("docs/notes.md", openInTaskId(9))).rejects.toThrow(
      OpenInWorktreeNotReadyException,
    );
  });

  it("says the folder is missing when the worktree left the disk", async () => {
    await boot(["finder"]);
    bed.folders.remove(WORKTREE);

    await expect(open("docs/notes.md")).rejects.toThrow(
      OpenInFolderMissingException,
    );
  });

  it("says the app is missing when its launch fails", async () => {
    await boot(["finder", "zed"]);
    bed.launcher.answer(
      { program: "open", args: ["-b", "dev.zed.Zed", NOTES] },
      { state: "missing" },
    );

    await expect(open("docs/notes.md")).rejects.toThrow(
      OpenInAppMissingException,
    );
  });
});
