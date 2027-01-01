import { Injectable } from "@nestjs/common";
import type { SyncOutbox } from "@repo/core/libs/sync/sync-outbox";
import type {
  DocumentWriter,
  TaskWriter,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import type {
  DocumentReadInput,
  DocumentRefusal,
  DocumentSaveArgs,
  DocumentUploadScope,
  TooLargeDocument,
} from "@repo/core/modules/shareable-document/domain/document/document.types";
import { DocumentFactsService } from "@repo/core/modules/shareable-document/services/document-facts/document-facts.service";
import {
  DocumentOwnerService,
  type TaskDocumentsReturn,
} from "@repo/core/modules/shareable-document/services/document-owner/document-owner.service";
import { DocumentScanService } from "@repo/core/modules/shareable-document/services/document-scan/document-scan.service";
import {
  type DocumentPlace,
  type DocumentSourceFile,
  DocumentSourceService,
} from "@repo/core/modules/shareable-document/services/document-source/document-source.service";
import { DocumentSyncOutboxesService } from "@repo/core/modules/shareable-document/services/document-sync-outboxes/document-sync-outboxes.service";
import { DocumentTooLargeService } from "@repo/core/modules/shareable-document/services/document-too-large/document-too-large.service";
import { SendableDocumentsService } from "@repo/core/modules/shareable-document/services/sendable-documents/sendable-documents.service";
import { ShareableContentService } from "@repo/core/modules/shareable-document/services/shareable-content/shareable-content.service";
import type { ShareableTask } from "@repo/core/modules/task/task.service";
import {
  DOCUMENT_UPLOAD_CEILING_BYTES,
  type DocumentSettings,
  documentKindOf,
} from "@repo/server-contract/document-path";

export type {
  DocumentReadInput,
  DocumentSaveArgs,
  DocumentUploadScope,
  NotShared,
  TooLargeDocument,
} from "@repo/core/modules/shareable-document/domain/document/document.types";

export { DocumentHeldBackEvent } from "@repo/core/modules/shareable-document/domain/document/document-held-back.event";

export type { DocumentSourceFile };

export interface ListedDocument {
  path: string;
  contentHash: string;
}

@Injectable()
export class ShareableDocumentService {
  public constructor(
    private readonly syncs: DocumentSyncOutboxesService,
    private readonly source: DocumentSourceService,
    private readonly scans: DocumentScanService,
    private readonly shareable: ShareableContentService,
    private readonly facts: DocumentFactsService,
    private readonly owners: DocumentOwnerService,
    private readonly large: DocumentTooLargeService,
    private readonly sendable: SendableDocumentsService,
  ) {}

  public leaveOrganisation(orgId: string, to: DocumentWriter): Promise<void> {
    return this.owners.leaveOrganisation(orgId, to);
  }

  public followTasks(tasks: readonly TaskWriter[]): Promise<void> {
    return this.owners.followTasks(tasks.map(({ taskId }) => taskId));
  }

  public returnTask(input: TaskDocumentsReturn): Promise<void> {
    return this.owners.returnTask(input);
  }

  public async placeOf(
    taskId: string,
    writers: readonly DocumentWriter[],
  ): Promise<DocumentPlace> {
    const rows = await Promise.all(
      writers.map((writer) => this.syncs.ofTasks(writer, [taskId])),
    );
    return this.source.placeOf(
      taskId,
      rows.flat().filter(({ deletedAt }) => deletedAt === null),
    );
  }

  public followMove(taskId: string): Promise<void> {
    return this.scans.followMove(taskId);
  }

  public updatedAts(taskIds: readonly string[]): Promise<Map<string, Date[]>> {
    return this.facts.updatedAts(taskIds);
  }

  public countShareable(task: ShareableTask): Promise<number> {
    return this.source.count(task);
  }

  public shareableFiles(
    task: ShareableTask,
  ): Promise<DocumentSourceFile[] | null> {
    return this.source.files(task);
  }

  public keptShareableFiles(taskId: string): Promise<string[] | null> {
    return this.source.keptFiles(taskId);
  }

  public restorable<Listed extends ListedDocument>(
    taskId: string,
    listed: readonly Listed[],
  ): Promise<Listed[] | null> {
    return this.source.restorable(taskId, listed);
  }

  public async accepts(
    { path, contentHash }: ListedDocument,
    bytes: Uint8Array,
  ): Promise<boolean> {
    const content = await this.shareable.contentOf(path, bytes);
    return content?.contentHash === contentHash;
  }

  public syncOutboxes(): readonly SyncOutbox<DocumentSaveArgs>[] {
    return this.syncs.all();
  }

  public sendableOf<Row extends Pick<DocumentSaveArgs, "path" | "deletedAt">>(
    orgId: string,
    rows: readonly Row[],
  ): Promise<ReadonlySet<Row>> {
    return this.sendable.pick(orgId, rows);
  }

  public rowsOfTasks(
    writer: DocumentWriter,
    taskIds: readonly string[],
  ): Promise<DocumentSaveArgs[]> {
    return this.syncs.ofTasks(writer, taskIds);
  }

  public scan(taskId: string): Promise<void> {
    return this.scans.scan(taskId);
  }

  public inventory(scope: DocumentUploadScope): Promise<number> {
    return this.scans.inventory(scope);
  }

  public follow(orgId: string, settings: DocumentSettings): Promise<void> {
    return this.scans.follow(orgId, settings);
  }

  public tooLarge(writer: DocumentWriter): Promise<TooLargeDocument[]> {
    return this.large.of(writer);
  }

  public refuse(document: DocumentRefusal): Promise<void> {
    return this.scans.refuse(document);
  }

  public async read(input: DocumentReadInput): Promise<Uint8Array | null> {
    if (documentKindOf(input.path) === null) {
      return null;
    }
    const read = await this.source.read({
      ...input,
      maxBytes: DOCUMENT_UPLOAD_CEILING_BYTES,
    });
    return read?.complete === true ? read.bytes : null;
  }

  public readKept(input: DocumentReadInput): Promise<Uint8Array | null> {
    return documentKindOf(input.path) === null
      ? Promise.resolve(null)
      : this.source.readKept({
          ...input,
          maxBytes: DOCUMENT_UPLOAD_CEILING_BYTES,
        });
  }
}
