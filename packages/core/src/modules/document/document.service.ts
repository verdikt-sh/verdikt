import { basename } from "node:path";

import { Injectable } from "@nestjs/common";
import type { DocumentReading } from "@repo/core/modules/document/domain/document/document.types";
import type { ListDocumentsResponseDto } from "@repo/core/modules/document/queries/list-documents/list-documents.response.dto";
import type { WorktreeFileListResponseDto } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.response.dto";
import type { DocumentBytesResponseDto } from "@repo/core/modules/document/queries/read-document-bytes/read-document-bytes.response.dto";
import type { FileContentResponseDto } from "@repo/core/modules/document/queries/read-document/read-document.response.dto";
import {
  DocumentListService,
  type NamedBytes,
} from "@repo/core/modules/document/services/document-list/document-list.service";
import {
  type DocumentListChangeResponseDto,
  DocumentWatchService,
  type WatchDocumentListInput,
  type WatchDocumentsOptions,
} from "@repo/core/modules/document/services/document-watch/document-watch.service";
import {
  type FileBytes,
  FileContentService,
  type UndatedFileContent,
} from "@repo/core/modules/document/services/file-content/file-content.service";
import {
  type TaskFolderSignalHandler,
  TaskFolderSignalService,
} from "@repo/core/modules/document/services/task-folder-signal/task-folder-signal.service";
import {
  type WatchWorktreeFilesInput,
  type WatchWorktreeFilesOptions,
  WorktreeFileListService,
} from "@repo/core/modules/document/services/worktree-file-list/worktree-file-list.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export type {
  DocumentListChangeResponseDto,
  WatchDocumentListInput,
  WatchDocumentsOptions,
} from "@repo/core/modules/document/services/document-watch/document-watch.service";

export type {
  WatchWorktreeFilesInput,
  WatchWorktreeFilesOptions,
} from "@repo/core/modules/document/services/worktree-file-list/worktree-file-list.service";

export type { DocumentReading } from "@repo/core/modules/document/domain/document/document.types";

export type { FileBytes, TaskFolderSignalHandler, UndatedFileContent };

export type FileContent = FileContentResponseDto;

export type DrawnFile = DocumentBytesResponseDto;

@Injectable()
export class DocumentService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly watch: DocumentWatchService,
    private readonly files: WorktreeFileListService,
    private readonly signals: TaskFolderSignalService,
    private readonly list: DocumentListService,
    private readonly contents: FileContentService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "document" });
  }

  public isDocument(name: string): boolean {
    return this.list.isDocument(name);
  }

  public watchList(
    input: WatchDocumentListInput,
    options: WatchDocumentsOptions,
  ): AsyncGenerator<DocumentListChangeResponseDto> {
    return this.watch.watchList(input, options);
  }

  public watchFiles(
    input: WatchWorktreeFilesInput,
    options: WatchWorktreeFilesOptions,
  ): AsyncGenerator<WorktreeFileListResponseDto> {
    return this.files.watchFiles(input, options);
  }

  public mediaTypeToDraw(path: string): string {
    return this.contents.mediaTypeToDraw(path);
  }

  public refuseTooLargeToShow(path: string, size: number): void {
    this.contents.refuseTooLargeToShow(path, size);
  }

  public fileOf(file: FileBytes): Promise<FileContent> {
    return this.contents.fileOf(file);
  }

  public undatedOf(
    file: Omit<FileBytes, "modifiedAt">,
  ): Promise<UndatedFileContent> {
    return this.contents.undatedOf(file);
  }

  public listOf(taskId: string): Promise<ListDocumentsResponseDto> {
    return this.list.read(taskId);
  }

  public isCommandAlone(file: NamedBytes): boolean {
    return this.list.isCommandAlone(file);
  }

  public readingOf(
    file: Omit<FileBytes, "modifiedAt">,
  ): DocumentReading | null {
    return this.list.readingOf(file);
  }

  public rescan(taskId: string): Promise<void> {
    return this.signals.rescan(taskId);
  }

  public onTaskFolderSignal(handler: TaskFolderSignalHandler): void {
    this.signals.handle(handler);
  }

  public watchedTaskIds(): string[] {
    return this.watch.watchedTaskIds();
  }

  public archivableCount(taskId: string): Promise<number | null> {
    return this.list.read(taskId).then(
      ({ documents }) =>
        new Set(documents.map(({ name }) => basename(name))).size,
      (error: unknown) => {
        this.logger.error("the documents of a task could not be counted", {
          taskId,
          err: error,
        });
        return null;
      },
    );
  }
}
