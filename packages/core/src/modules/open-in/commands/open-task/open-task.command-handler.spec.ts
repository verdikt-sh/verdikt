import { CommandBus } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { OpenTaskCommand } from "@repo/core/modules/open-in/commands/open-task/open-task.command";
import { SaveOpenInCommand } from "@repo/core/modules/open-in/commands/save-open-in/save-open-in.command";
import {
  OpenInAppMissingException,
  OpenInCommandFailedException,
  OpenInFolderMissingException,
  OpenInProgramRefusedException,
  OpenInWorktreeNotReadyException,
} from "@repo/core/modules/open-in/domain/open-in/open-in.exceptions";
import {
  bootOpenIn,
  type OpenInBed,
  openInTaskId,
} from "@repo/core/test-utils/open-in-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WORKTREE = "/fake/home/Verdikt/worktrees/platform/fix-the-login";
const TMUX = {
  id: "8b0f6e8e-1d1a-4c51-9f6e-2b1d8a1f0c11",
  kind: "command" as const,
  name: "tmux window",
  command: "tmux new-window -c {path}",
};

describe("OpenTaskCommandHandler", () => {
  let bed: OpenInBed;
  let taskId: string;

  function open(itemId: string, id = taskId) {
    return bed.module
      .get(CommandBus)
      .execute(new OpenTaskCommand({ taskId: id, itemId }));
  }

  beforeEach(async () => {
    bed = await bootOpenIn({ detected: ["finder"] });
    taskId = await bed.createTask({ index: 1, title: "Fix the login" });
    await vi.waitFor(() => bed.worktreeOf(taskId));
    bed.folders.addFolder(WORKTREE);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("opens the worktree in an app of the catalog by its bundle identifier, without detecting the apps", async () => {
    await expect(open("zed")).resolves.toEqual({
      shown: "~/Verdikt/worktrees/platform/fix-the-login",
    });

    expect(bed.launcher.plans).toEqual([
      {
        itemId: "zed",
        program: "open",
        args: ["-b", "dev.zed.Zed", WORKTREE],
        cwd: "/",
        env: {},
      },
    ]);
  });

  it("opens the worktree in Finder", async () => {
    await open("finder");

    expect(bed.launcher.plans[0]?.args).toEqual([WORKTREE]);
  });

  it("refuses Finder a folder that is an app, which it would start", async () => {
    bed.folders.addFolder("/code/Tool.app");
    bed.folders.addLink(WORKTREE, "/code/Tool.app");

    await expect(open("finder")).rejects.toThrow(OpenInProgramRefusedException);
    expect(bed.launcher.plans).toEqual([]);
  });

  it("opens in Finder a repo folder whose name ends like a program", async () => {
    bed.folders.addFolder("/code/cal.com");
    bed.folders.addLink(WORKTREE, "/code/cal.com");

    await open("finder");

    expect(bed.launcher.plans[0]?.args).toEqual(["/code/cal.com"]);
  });

  it("runs a custom command in the worktree, and shows it with the path in place", async () => {
    await bed.module
      .get(CommandBus)
      .execute(new SaveOpenInCommand({ items: [TMUX] }));

    await expect(open(TMUX.id)).resolves.toEqual({
      shown: "tmux new-window -c ~/Verdikt/worktrees/platform/fix-the-login",
    });
    expect(bed.launcher.plans).toEqual([
      {
        itemId: TMUX.id,
        program: "shell",
        args: ['tmux new-window -c "$VERDIKT_OPEN_PATH"'],
        cwd: WORKTREE,
        env: { VERDIKT_OPEN_PATH: WORKTREE },
      },
    ]);
  });

  it("says the worktree is not ready for a task without one", async () => {
    await expect(open("zed", openInTaskId(9))).rejects.toThrow(
      OpenInWorktreeNotReadyException,
    );
    expect(bed.launcher.plans).toEqual([]);
  });

  it("says the folder is missing when the worktree left the disk", async () => {
    bed.folders.remove(WORKTREE);

    await expect(open("zed")).rejects.toThrow(OpenInFolderMissingException);
    expect(bed.launcher.plans).toEqual([]);
  });

  it("refuses an item that is neither an app Verdikt knows nor a stored command", async () => {
    await expect(open("sublime")).rejects.toThrow(ArgumentInvalidException);
    expect(bed.launcher.plans).toEqual([]);
  });

  it("says the app is missing when open exits in error", async () => {
    bed.launcher.answer(
      { program: "open", args: ["-b", "dev.zed.Zed", WORKTREE] },
      { state: "exited", code: 1 },
    );

    await expect(open("zed")).rejects.toThrow(OpenInAppMissingException);
  });

  it("says a custom command failed when it exits in error", async () => {
    await bed.module
      .get(CommandBus)
      .execute(new SaveOpenInCommand({ items: [TMUX] }));
    bed.launcher.answer(
      { program: "shell", args: ['tmux new-window -c "$VERDIKT_OPEN_PATH"'] },
      { state: "exited", code: 1 },
    );

    await expect(open(TMUX.id)).rejects.toThrow(OpenInCommandFailedException);
  });
});
