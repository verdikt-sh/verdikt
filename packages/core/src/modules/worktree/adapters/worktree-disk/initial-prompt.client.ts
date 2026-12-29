import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { isTaken } from "@repo/core/libs/fs/fs-errors";
import { scriptPresenceAt } from "@repo/core/libs/fs/script-file";
import { IGNORE_EVERYTHING } from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.schema";
import {
  INITIAL_PROMPT_FILE,
  TASK_FOLDER_LINKED,
  type TaskFileInput,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { TASKS_FOLDER } from "@repo/core/modules/worktree/domain/worktree/worktree.types";

export class InitialPromptClient {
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
    const folder = join(TASKS_FOLDER, slug);
    const presence = await scriptPresenceAt({
      root: worktree,
      path: flag === "w" ? join(folder, INITIAL_PROMPT_FILE) : folder,
    });
    if (presence === "link") {
      throw new ArgumentInvalidException(TASK_FOLDER_LINKED);
    }
    const tasks = join(worktree, TASKS_FOLDER);
    await mkdir(join(tasks, slug), { recursive: true });
    try {
      await writeFile(join(tasks, ".gitignore"), IGNORE_EVERYTHING, {
        flag: "wx",
      });
    } catch (error) {
      if (!isTaken(error)) {
        throw error;
      }
    }
    await writeFile(join(tasks, slug, INITIAL_PROMPT_FILE), prompt, { flag });
  }
}
