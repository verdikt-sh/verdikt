import { Injectable } from "@nestjs/common";
import {
  FIRST_RUN,
  filedDocumentIn,
  playedRunIn,
  RUN_DOCUMENTS,
} from "@repo/sdk/variant-path";
import {
  isTaskDocument,
  isTaskFolderName,
} from "@repo/server-contract/document-path";

interface ChangedPath {
  path: string;
  change: "added" | "modified" | "deleted";
}

@Injectable()
export class RunDocumentService {
  public codeIn<File extends ChangedPath>(
    changes: readonly File[],
    taskFolder: string | null,
  ): File[] {
    return changes.filter(({ path }) => this.nameOf(path, taskFolder) === null);
  }

  public documentsIn(
    changes: readonly ChangedPath[],
    { taskFolder, runKey }: { taskFolder: string | null; runKey: string },
  ): { name: string; path: string }[] {
    return changes.flatMap(({ path, change }) => {
      const name = this.nameOf(path, taskFolder);
      return name !== null && change !== "deleted" && this.isOf(runKey, name)
        ? [{ name, path }]
        : [];
    });
  }

  private nameOf(path: string, taskFolder: string | null): string | null {
    return taskFolder !== null && path.startsWith(`${taskFolder}/`)
      ? path.slice(taskFolder.length + 1)
      : null;
  }

  private isOf(runKey: string, name: string): boolean {
    if (!isTaskDocument(name) || !isTaskFolderName(name)) {
      return false;
    }
    const filed = filedDocumentIn(name);
    return (
      filed === null ||
      (filed.slug !== RUN_DOCUMENTS &&
        (filed.key ?? FIRST_RUN) === (playedRunIn(runKey)?.key ?? runKey))
    );
  }
}
