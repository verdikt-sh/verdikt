import { Injectable } from "@nestjs/common";
import type { DocumentWriter } from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import type {
  DocumentReadInput,
  TooLargeDocument,
} from "@repo/core/modules/shareable-document/domain/document/document.types";
import {
  DocumentFilesService,
  type RefusedFile,
} from "@repo/core/modules/shareable-document/services/document-files/document-files.service";
import { DocumentSettingsService } from "@repo/core/modules/shareable-document/services/document-settings/document-settings.service";
import { statedBy } from "@repo/core/modules/shareable-document/services/document-source/document-source.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  type DocumentSettings,
  documentKindOf,
  sharingOf,
} from "@repo/server-contract/document-path";

function fileKeyOf({ taskId, path }: DocumentReadInput): string {
  return `${taskId}:${path}`;
}

function isOverLimit(
  path: string,
  { size, settings }: { size: number; settings: DocumentSettings },
): boolean {
  const kind = documentKindOf(path);
  const sharing = kind === null ? "shared" : sharingOf(kind, size, settings);
  return sharing !== "shared" && sharing.notShared === "size";
}

@Injectable()
export class DocumentTooLargeService {
  private readonly refusedByServer = new Map<string, string>();

  public constructor(
    private readonly files: DocumentFilesService,
    private readonly settings: DocumentSettingsService,
    private readonly tasks: TaskService,
  ) {}

  public async refuse(document: DocumentReadInput): Promise<void> {
    const stamp = await this.files.refuse(document.taskId, document.path);
    if (stamp !== null) {
      this.refusedByServer.set(fileKeyOf(document), stamp);
    }
  }

  public async of({
    orgId,
    owner,
  }: DocumentWriter): Promise<TooLargeDocument[]> {
    const settings = this.settings.followed(orgId);
    const found =
      settings === null
        ? []
        : (await this.files.refused()).flatMap((file) =>
            this.tooLargeOf(file, settings),
          );
    if (found.length === 0) {
      return [];
    }
    const tasks = await this.tasks.factsOf([
      ...new Set(found.map(({ taskId }) => taskId)),
    ]);
    return found.filter(({ taskId }) => {
      const task = tasks.get(taskId);
      return (
        task?.mine === true &&
        task.listed &&
        task.orgId === orgId &&
        task.owner === owner
      );
    });
  }

  public marksOf(
    files: readonly RefusedFile[],
    settings: DocumentSettings | null,
  ): ReadonlySet<string> {
    return new Set(
      settings === null
        ? []
        : files
            .filter((file) => this.tooLargeOf(file, settings).length > 0)
            .map(({ taskId, path, stamp }) =>
              [taskId, path, stamp, settings.maxBytes].join(":"),
            ),
    );
  }

  private tooLargeOf(
    { taskId, path, stamp }: RefusedFile,
    settings: DocumentSettings,
  ): TooLargeDocument[] {
    const { size, modifiedAt } = statedBy(stamp);
    const found = { taskId, path, size, since: modifiedAt };
    if (isOverLimit(path, { size, settings })) {
      return [{ ...found, maxBytes: settings.maxBytes }];
    }
    return this.refusedByServer.get(fileKeyOf({ taskId, path })) === stamp
      ? [{ ...found, maxBytes: null }]
      : [];
  }
}
