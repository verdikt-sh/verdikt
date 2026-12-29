import { basename, dirname, join, relative } from "node:path";

import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { InMemoryDisk } from "@repo/core/modules/worktree/adapters/worktree-disk/in-memory-kept-documents.client";
import { IGNORE_EVERYTHING } from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.schema";
import {
  INITIAL_PROMPT_FILE,
  TASK_FOLDER_OUTSIDE,
  type TaskFileInput,
  type TaskFolderNamesInput,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { TASKS_FOLDER } from "@repo/core/modules/worktree/domain/worktree/worktree.types";
import {
  isTaskFolderName,
  VARIANTS_FOLDER,
} from "@repo/server-contract/document-path";

export class InMemoryTaskFolderClient {
  public constructor(private readonly disk: InMemoryDisk) {}

  public write({ worktree, slug, prompt }: TaskFileInput): Promise<void> {
    const folder = this.insideOf(worktree, join(TASKS_FOLDER, slug));
    const file =
      folder === null
        ? null
        : this.insideOf(
            worktree,
            join(TASKS_FOLDER, slug, INITIAL_PROMPT_FILE),
          );
    if (file === null) {
      return Promise.reject(new ArgumentInvalidException(TASK_FOLDER_OUTSIDE));
    }
    const ignore = this.disk.realOf(join(worktree, TASKS_FOLDER, ".gitignore"));
    if (!this.disk.files.has(ignore)) {
      this.disk.write({ path: ignore, content: IGNORE_EVERYTHING });
    }
    this.disk.write({ path: file, content: prompt });
    return Promise.resolve();
  }

  public hasTaskFile({ worktree, slug }: TaskFolderNamesInput): boolean {
    const folder = this.insideOf(worktree, join(TASKS_FOLDER, slug));
    if (folder === null) {
      return false;
    }
    const file = join(folder, INITIAL_PROMPT_FILE);
    return this.disk.files.has(file) || this.disk.links.has(file);
  }

  public insideOf(worktree: string, path: string): string | null {
    const root = this.disk.realOf(worktree);
    const real = this.disk.realOf(join(worktree, path));
    return real.startsWith(`${root}/`) ? real : null;
  }

  public filesOf({
    worktree,
    slug,
  }: TaskFolderNamesInput): { name: string; path: string }[] {
    const inside = join(TASKS_FOLDER, slug);
    const folder = this.insideOf(worktree, inside);
    if (folder === null) {
      return [];
    }
    const variants = this.insideOf(worktree, join(inside, VARIANTS_FOLDER));
    return [...this.disk.files.keys()]
      .filter((path) => !this.disk.madeFolders.has(path))
      .flatMap((path) => {
        if (dirname(path) === folder) {
          return [{ name: basename(path), path }];
        }
        const name =
          variants === null
            ? ""
            : join(VARIANTS_FOLDER, relative(variants, path));
        return name.startsWith(`${VARIANTS_FOLDER}/`) && isTaskFolderName(name)
          ? [{ name, path }]
          : [];
      });
  }
}
