import { Injectable } from "@nestjs/common";

const TASK_FOLDER_DOCUMENT =
  /^\.verdikt\/tasks\/(?<folder>[^/]+)\/(?<name>[^/]+)$/u;

const ADDED_FILES = "repo";

@Injectable()
export class LockedCopiesFilesDomainService {
  public copyOf(path: string): string {
    return this.lockedCopyOf(path) ?? `${ADDED_FILES}/${path}`;
  }

  public lockedCopyOf(path: string): string | null {
    return TASK_FOLDER_DOCUMENT.exec(path)?.groups?.name ?? null;
  }

  public taskFolderOf(paths: readonly string[]): string | null {
    for (const path of paths) {
      const folder = TASK_FOLDER_DOCUMENT.exec(path)?.groups?.folder;
      if (folder !== undefined) {
        return folder;
      }
    }
    return null;
  }
}
