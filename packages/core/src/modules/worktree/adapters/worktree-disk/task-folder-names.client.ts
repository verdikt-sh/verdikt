import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import {
  isTaskFolderName,
  VARIANTS_FOLDER,
  variantDocumentsOf,
} from "@repo/server-contract/document-path";

export class TaskFolderNamesClient {
  public async namesOf(folder: string): Promise<string[]> {
    const variants = join(folder, VARIANTS_FOLDER);
    const labels = await this.entriesOf(variants, (entry) =>
      entry.isDirectory(),
    );
    const nested = await Promise.all(
      labels.map(async (label) =>
        (await this.fileNames(join(variants, label)))
          .map((name) => `${variantDocumentsOf(label)}/${name}`)
          .filter(isTaskFolderName),
      ),
    );
    return [...(await this.fileNames(folder)), ...nested.flat()];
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
