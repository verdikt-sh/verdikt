import type { Dirent } from "node:fs";
import { readdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import { isInside } from "@repo/core/modules/worktree/adapters/worktree-disk/placed-documents.client";
import type { TaskFolderNamesInput } from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { TASKS_FOLDER } from "@repo/core/modules/worktree/domain/worktree/worktree.types";
import {
  isTaskFolderName,
  VARIANTS_FOLDER,
} from "@repo/server-contract/document-path";

interface TaskFolderPlace {
  root: string;
  folder: string;
}

export class TaskFolderNamesClient {
  public async placeOf({
    worktree,
    slug,
  }: TaskFolderNamesInput): Promise<TaskFolderPlace | null> {
    const root = await this.realOf(worktree);
    const folder =
      root === null
        ? null
        : await this.realInside(root, join(root, TASKS_FOLDER, slug));
    return root === null || folder === null ? null : { root, folder };
  }

  public async namesOf({ root, folder }: TaskFolderPlace): Promise<string[]> {
    const variants = await this.realInside(root, join(folder, VARIANTS_FOLDER));
    return [
      ...(await this.fileNames(folder)),
      ...(variants === null ? [] : await this.variantNames(variants)),
    ];
  }

  private async variantNames(variants: string): Promise<string[]> {
    const labels = await this.entriesOf(variants, (entry) =>
      entry.isDirectory(),
    );
    const nested = await Promise.all(
      labels.map(async (label) =>
        (await this.fileNames(join(variants, label)))
          .map((name) => `${VARIANTS_FOLDER}/${label}/${name}`)
          .filter(isTaskFolderName),
      ),
    );
    return nested.flat();
  }

  private async realInside(root: string, path: string): Promise<string | null> {
    const real = await this.realOf(path);
    return real !== null && isInside(root, real) ? real : null;
  }

  private async realOf(path: string): Promise<string | null> {
    try {
      return await realpath(path);
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  }

  private fileNames(folder: string): Promise<string[]> {
    return this.entriesOf(folder, (entry) => entry.isFile());
  }

  private async entriesOf(
    folder: string,
    keep: (entry: Dirent) => boolean,
  ): Promise<string[]> {
    try {
      const entries = await readdir(folder, { withFileTypes: true });
      return entries.filter(keep).map((entry) => entry.name);
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    }
  }
}
