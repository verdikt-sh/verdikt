import { mkdir, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { isTaken } from "@repo/core/libs/fs/fs-errors";
import { IGNORE_EVERYTHING } from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.schema";
import {
  entryAt,
  isInside,
  PlacedDocumentsClient,
} from "@repo/core/modules/worktree/adapters/worktree-disk/placed-documents.client";
import {
  INITIAL_PROMPT_FILE,
  TASK_FOLDER_OUTSIDE,
  type TaskFileInput,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { TASKS_FOLDER } from "@repo/core/modules/worktree/domain/worktree/worktree.types";

export class InitialPromptClient {
  private readonly placed = new PlacedDocumentsClient();

  public write(input: TaskFileInput): Promise<void> {
    return this.writeWith(input, "w");
  }

  public async restore(input: TaskFileInput): Promise<boolean> {
    try {
      await this.writeWith(input, "wx");
      return true;
    } catch (error) {
      if (isTaken(error)) {
        return false;
      }
      throw error;
    }
  }

  private async writeWith(
    { worktree, slug, prompt }: TaskFileInput,
    flag: "w" | "wx",
  ): Promise<void> {
    await mkdir(worktree, { recursive: true });
    const root = await realpath(worktree);
    const folder = await this.placed.folderInside(
      root,
      `${TASKS_FOLDER}/${slug}`,
    );
    if (folder === null) {
      throw new ArgumentInvalidException(TASK_FOLDER_OUTSIDE);
    }
    const named = join(folder, INITIAL_PROMPT_FILE);
    const file = flag === "w" ? await this.writableAt(root, named) : named;
    if (file === null) {
      throw new ArgumentInvalidException(TASK_FOLDER_OUTSIDE);
    }
    try {
      await writeFile(
        join(root, TASKS_FOLDER, ".gitignore"),
        IGNORE_EVERYTHING,
        { flag: "wx" },
      );
    } catch (error) {
      if (!isTaken(error)) {
        throw error;
      }
    }
    await writeFile(file, prompt, { flag });
  }

  private async writableAt(root: string, file: string): Promise<string | null> {
    if ((await entryAt(file)) === null) {
      return file;
    }
    const real = await realpath(file).catch(() => null);
    return real !== null && isInside(root, real) ? real : null;
  }
}
